'use strict';

// leaderboard/db.js — Turso (libSQL) backed persistent activity leaderboard.
//
// One row per (guild, user), all-time message_count and vc_seconds. This is
// a different store than api/activity-tracker.js, which only tracks
// "today"'s counters for the Overview chart and resets at UTC midnight.
//
// @libsql/client talks Turso's Hrana protocol directly — no ORM. The write
// path is one batched multi-row UPSERT per flush, and the read path is two
// ranked window-function queries (SQLite has supported window functions
// since 3.25, libSQL inherits that, so these read exactly like the
// Postgres versions this replaced — only the bind-parameter style and a
// few type names changed).

const { createClient } = require('@libsql/client');

let client = null;
let schemaReady = null; // memoized ensureSchema() promise — run once per process

function isConfigured() {
  return Boolean(process.env.TURSO_DATABASE_URL);
}

function getClient() {
  if (!isConfigured()) return null;
  if (!client) {
    client = createClient({
      url: process.env.TURSO_DATABASE_URL,
      authToken: process.env.TURSO_AUTH_TOKEN, // required for libsql:// / https:// URLs; Turso always issues one for a remote DB.
    });
  }
  return client;
}

function toIso(value) {
  return value instanceof Date ? value.toISOString() : value;
}

function ensureSchema() {
  const c = getClient();
  if (!c) return Promise.resolve();
  if (!schemaReady) {
    schemaReady = (async () => {
      await c.execute(`
        CREATE TABLE IF NOT EXISTS user_activity (
          guild_id        TEXT    NOT NULL,
          user_id         TEXT    NOT NULL,
          message_count   INTEGER NOT NULL DEFAULT 0,
          vc_seconds      INTEGER NOT NULL DEFAULT 0,
          last_message_at TEXT,
          last_vc_join_at TEXT,
          PRIMARY KEY (guild_id, user_id)
        );
      `);
      await c.execute(`CREATE INDEX IF NOT EXISTS idx_user_activity_guild_messages ON user_activity (guild_id, message_count DESC);`);
      await c.execute(`CREATE INDEX IF NOT EXISTS idx_user_activity_guild_vc ON user_activity (guild_id, vc_seconds DESC);`);
    })();
  }
  return schemaReady;
}

/**
 * Batch-upsert message counts for one flush window.
 * `counts` is a Map<"guildId:userId", pendingCount>. One multi-row INSERT
 * for the whole buffer — even on a 58K-member guild this is a handful of
 * distinct active users per 30s tick, never one round trip per member.
 */
async function flushMessageCounts(counts) {
  const c = getClient();
  if (!c || counts.size === 0) return;

  const nowIso = new Date().toISOString();
  const tuples = [];
  const args = [];
  for (const [compositeKey, count] of counts) {
    const sep = compositeKey.indexOf(':');
    const guildId = compositeKey.slice(0, sep);
    const userId = compositeKey.slice(sep + 1);
    tuples.push('(?, ?, ?, ?)');
    args.push(guildId, userId, count, nowIso);
  }

  await c.execute({
    sql: `INSERT INTO user_activity (guild_id, user_id, message_count, last_message_at)
          VALUES ${tuples.join(', ')}
          ON CONFLICT(guild_id, user_id) DO UPDATE SET
            message_count   = message_count + excluded.message_count,
            last_message_at = excluded.last_message_at;`,
    args,
  });
}

/** Record that a VC session started now (or at `joinedAt` if given). */
async function recordVcJoin(guildId, userId, joinedAt) {
  const c = getClient();
  if (!c) return;
  await c.execute({
    sql: `INSERT INTO user_activity (guild_id, user_id, last_vc_join_at)
          VALUES (?, ?, ?)
          ON CONFLICT(guild_id, user_id) DO UPDATE SET last_vc_join_at = excluded.last_vc_join_at;`,
    args: [guildId, userId, toIso(joinedAt)],
  });
}

/** Credit `elapsedSeconds` to the running total and clear the open session. */
async function flushVcSession(guildId, userId, elapsedSeconds) {
  const c = getClient();
  if (!c) return;
  const seconds = Math.max(0, Math.floor(elapsedSeconds));
  await c.execute({
    sql: `INSERT INTO user_activity (guild_id, user_id, vc_seconds, last_vc_join_at)
          VALUES (?, ?, ?, NULL)
          ON CONFLICT(guild_id, user_id) DO UPDATE SET
            vc_seconds      = vc_seconds + excluded.vc_seconds,
            last_vc_join_at = NULL;`,
    args: [guildId, userId, seconds],
  });
}

/**
 * Rows with a join recorded but no matching leave — i.e. the bot crashed or
 * restarted while that user was in voice. Used once per guild on startup.
 */
async function getStaleVcSessions(guildId) {
  const c = getClient();
  if (!c) return [];
  const result = await c.execute({
    sql: `SELECT user_id, last_vc_join_at FROM user_activity WHERE guild_id = ? AND last_vc_join_at IS NOT NULL;`,
    args: [guildId],
  });
  return result.rows.map((r) => ({ user_id: r.user_id, last_vc_join_at: r.last_vc_join_at }));
}

/**
 * Ranked, paginated leaderboard for one guild.
 * @param {string} type  "messages" | "vc" — caller must already have
 *   validated this; it selects which literal column name gets interpolated
 *   below, never raw user input.
 */
async function getLeaderboard(guildId, type, page, limit) {
  const c = getClient();
  if (!c) return { rows: [], total: 0 };

  const column = type === 'vc' ? 'vc_seconds' : 'message_count';
  const offset = (Math.max(1, page) - 1) * limit;

  const result = await c.execute({
    sql: `SELECT user_id, message_count, vc_seconds, total,
                 RANK() OVER (ORDER BY ${column} DESC) AS rank
          FROM (
            SELECT user_id, message_count, vc_seconds, COUNT(*) OVER() AS total
            FROM user_activity
            WHERE guild_id = ?
          ) AS t
          ORDER BY ${column} DESC, user_id ASC
          LIMIT ? OFFSET ?;`,
    args: [guildId, limit, offset],
  });

  return {
    total: result.rows[0] ? Number(result.rows[0].total) : 0,
    rows: result.rows.map((r) => ({
      rank: Number(r.rank),
      userId: r.user_id,
      messageCount: Number(r.message_count),
      vcSeconds: Number(r.vc_seconds),
    })),
  };
}

/** One user's exact counts and rank on both leaderboards. Null if they have no recorded activity. */
async function getUserStats(guildId, userId) {
  const c = getClient();
  if (!c) return null;
  const result = await c.execute({
    sql: `SELECT message_count, vc_seconds, msg_rank, vc_rank FROM (
            SELECT user_id, message_count, vc_seconds,
                   RANK() OVER (ORDER BY message_count DESC) AS msg_rank,
                   RANK() OVER (ORDER BY vc_seconds DESC) AS vc_rank
            FROM user_activity
            WHERE guild_id = ?
          ) AS t
          WHERE user_id = ?;`,
    args: [guildId, userId],
  });
  if (result.rows.length === 0) return null;
  const r = result.rows[0];
  return {
    messageCount: Number(r.message_count),
    messageRank: Number(r.msg_rank),
    vcSeconds: Number(r.vc_seconds),
    vcRank: Number(r.vc_rank),
  };
}

/** "42h 18m" / "9m" — zero-padding and seconds are noise at leaderboard scale. */
function formatVcSeconds(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h === 0 ? `${m}m` : `${h}h ${m}m`;
}

module.exports = {
  isConfigured,
  ensureSchema,
  flushMessageCounts,
  recordVcJoin,
  flushVcSession,
  getStaleVcSessions,
  getLeaderboard,
  getUserStats,
  formatVcSeconds,
};
