'use strict';

// api/turso.js — shared libSQL/Turso client for the bot process.
//
// This is the cross-process handoff: the bot pushes live numbers here, the
// dashboard (running on Vercel) reads the SAME rows straight out of Turso
// instead of calling the bot's own Express API over the network — no TLS
// reverse-proxy needed in front of the VPS for this data to reach Vercel.
//
// Schema is created on first use (CREATE TABLE IF NOT EXISTS) — an empty/
// fresh Turso database "just works" the first time the bot starts talking
// to it. Mirrors dashboard/src/lib/turso.ts table-for-table; both processes
// read and write the exact same two tables.
//
// TURSO_DATABASE_URL not set -> every function below is a safe no-op.
// The bot keeps working off history.json / activity-stats.json exactly as
// before; nothing breaks, Turso just isn't fed.

const { createClient } = require('@libsql/client');

let client = null;
let clientAttempted = false;

function getClient() {
  if (clientAttempted) return client;
  clientAttempted = true;
  const url = process.env.TURSO_DATABASE_URL;
  if (!url) {
    console.log('[turso] TURSO_DATABASE_URL not set — skipping, local files stay the source of truth.');
    return null;
  }
  const authToken = process.env.TURSO_AUTH_TOKEN;
  try {
    client = createClient(authToken ? { url, authToken } : { url });
  } catch (err) {
    console.error('[turso] failed to create client:', err.message);
    client = null;
  }
  return client;
}

let schemaPromise = null;

/** CREATE TABLE IF NOT EXISTS for both tables. Idempotent — safe every call. */
function ensureSchema() {
  const db = getClient();
  if (!db) return Promise.resolve(false);
  if (!schemaPromise) {
    schemaPromise = db
      .batch(
        [
          `CREATE TABLE IF NOT EXISTS guild_stats (
             guild_id TEXT PRIMARY KEY,
             member_count INTEGER NOT NULL DEFAULT 0,
             online_count INTEGER NOT NULL DEFAULT 0,
             updated_at INTEGER NOT NULL DEFAULT 0
           )`,
          `CREATE TABLE IF NOT EXISTS activity_daily (
             guild_id TEXT NOT NULL,
             date TEXT NOT NULL,
             messages INTEGER NOT NULL DEFAULT 0,
             commands INTEGER NOT NULL DEFAULT 0,
             yesterday_messages INTEGER,
             yesterday_commands INTEGER,
             hourly_messages TEXT NOT NULL DEFAULT '[]',
             hourly_voice TEXT NOT NULL DEFAULT '[]',
             hourly_commands TEXT NOT NULL DEFAULT '[]',
             updated_at INTEGER NOT NULL DEFAULT 0,
             PRIMARY KEY (guild_id, date)
           )`,
        ],
        'write'
      )
      // CREATE TABLE IF NOT EXISTS only helps on a fresh database — this
      // table has been live since before hourly_commands existed, so the
      // column needs an explicit ALTER on whatever Turso DB is already
      // running. SQLite has no "ADD COLUMN IF NOT EXISTS"; the duplicate-
      // column error on a DB that already has it is expected and ignored.
      .then(() => db.execute(`ALTER TABLE activity_daily ADD COLUMN hourly_commands TEXT NOT NULL DEFAULT '[]'`).catch(() => {}))
      .then(() => {
        console.log('[turso] schema ready (guild_stats, activity_daily).');
        return true;
      })
      .catch((err) => {
        console.error('[turso] schema init failed:', err.message);
        schemaPromise = null;
        return false;
      });
  }
  return schemaPromise;
}

async function upsertGuildStats(guildId, memberCount, onlineCount) {
  const db = getClient();
  if (!db) return false;
  await ensureSchema();
  // libSQL's bind layer throws "Unsupported type of value" on undefined/NaN —
  // guild.memberCount reads undefined on a guild shell that hasn't finished
  // hydrating yet (reconnect window, GUILD_CREATE race). Guard at the bind
  // boundary so a transient cache gap never takes the flush timer down.
  const mCount = Number.isFinite(memberCount) ? memberCount : 0;
  const oCount = Number.isFinite(onlineCount) ? onlineCount : 0;
  try {
    await db.execute({
      sql: `INSERT INTO guild_stats (guild_id, member_count, online_count, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(guild_id) DO UPDATE SET
              member_count = excluded.member_count,
              online_count = excluded.online_count,
              updated_at = excluded.updated_at`,
      args: [guildId, mCount, oCount, Date.now()],
    });
    return true;
  } catch (err) {
    console.error('[turso] upsertGuildStats failed:', err.message);
    return false;
  }
}

async function upsertActivityDaily(guildId, rec) {
  const db = getClient();
  if (!db) return false;
  await ensureSchema();
  try {
    await db.execute({
      sql: `INSERT INTO activity_daily
              (guild_id, date, messages, commands, yesterday_messages, yesterday_commands, hourly_messages, hourly_voice, hourly_commands, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(guild_id, date) DO UPDATE SET
              messages = excluded.messages,
              commands = excluded.commands,
              yesterday_messages = excluded.yesterday_messages,
              yesterday_commands = excluded.yesterday_commands,
              hourly_messages = excluded.hourly_messages,
              hourly_voice = excluded.hourly_voice,
              hourly_commands = excluded.hourly_commands,
              updated_at = excluded.updated_at`,
      args: [
        guildId,
        rec.date,
        rec.messages,
        rec.commands,
        rec.yesterdayMessages,
        rec.yesterdayCommands,
        JSON.stringify(rec.hourlyMessages),
        JSON.stringify(rec.hourlyVoice),
        JSON.stringify(rec.hourlyCommands || []),
        Date.now(),
      ],
    });
    return true;
  } catch (err) {
    console.error('[turso] upsertActivityDaily failed:', err.message);
    return false;
  }
}

module.exports = {
  HAS_TURSO: Boolean(process.env.TURSO_DATABASE_URL),
  getClient,
  ensureSchema,
  upsertGuildStats,
  upsertActivityDaily,
};
