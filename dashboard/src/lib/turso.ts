/**
 * Shared libSQL/Turso client for the dashboard.
 *
 * Reads the exact same two tables the bot writes (see ../../../api/turso.js
 * on the bot side — table-for-table identical schema, kept in sync by hand
 * since the two processes don't share a build). This is the cross-process
 * handoff: the bot pushes live numbers, Vercel reads them straight out of
 * Turso instead of calling the bot's own Express API over the network,
 * which needs its own TLS reverse-proxy in front of the VPS to work at all
 * from a browser/serverless origin.
 *
 * TURSO_DATABASE_URL not set -> every function below returns null/false.
 * Callers degrade to the existing formula-derived demo numbers.
 */
import { createClient, type Client } from "@libsql/client";

export const HAS_TURSO = Boolean(process.env.TURSO_DATABASE_URL);

let client: Client | null = null;
let attempted = false;

function getClient(): Client | null {
  if (attempted) return client;
  attempted = true;
  const url = process.env.TURSO_DATABASE_URL;
  if (!url) return null;
  const authToken = process.env.TURSO_AUTH_TOKEN;
  try {
    client = createClient(authToken ? { url, authToken } : { url });
  } catch (err) {
    console.error("[turso] failed to create client:", (err as Error).message);
    client = null;
  }
  return client;
}

let schemaPromise: Promise<boolean> | null = null;

/** CREATE TABLE IF NOT EXISTS for both tables. Idempotent — safe every call. */
export function ensureSchema(): Promise<boolean> {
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
        "write"
      )
      // Same ALTER-and-ignore as the bot side (api/turso.js) — this table
      // predates hourly_commands on any DB that's already been running.
      .then(() => db.execute(`ALTER TABLE activity_daily ADD COLUMN hourly_commands TEXT NOT NULL DEFAULT '[]'`).catch(() => {}))
      .then(() => true)
      .catch((err) => {
        console.error("[turso] schema init failed:", (err as Error).message);
        schemaPromise = null;
        return false;
      });
  }
  return schemaPromise;
}

export interface GuildStatsRow {
  memberCount: number;
  onlineCount: number;
  updatedAt: number;
}

export interface ActivityDailyRow {
  date: string;
  messages: number;
  commands: number;
  yesterdayMessages: number | null;
  yesterdayCommands: number | null;
  hourlyMessages: number[];
  hourlyVoice: number[];
  hourlyCommands: number[];
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

// 5-minute buckets across a UTC day — used to be 24 hourly buckets. Matches
// BUCKETS_PER_DAY in api/activity-tracker.js on the bot side; both processes
// read and write the same array length.
const BUCKETS_PER_DAY = 288;

function emptyActivity(): ActivityDailyRow {
  return {
    date: todayKey(),
    messages: 0,
    commands: 0,
    yesterdayMessages: null,
    yesterdayCommands: null,
    hourlyMessages: new Array(BUCKETS_PER_DAY).fill(0),
    hourlyVoice: new Array(BUCKETS_PER_DAY).fill(0),
    hourlyCommands: new Array(BUCKETS_PER_DAY).fill(0),
  };
}

function safeHourlyArray(raw: unknown): number[] {
  try {
    const parsed = JSON.parse(String(raw ?? "[]"));
    // Accept either shape during the rollover: a row written before this
    // bucket-size change still has 24 hourly entries until the bot's next
    // UTC-midnight rollover rewrites it at 288. Reject anything else instead
    // of silently indexing past the array.
    if (Array.isArray(parsed) && (parsed.length === BUCKETS_PER_DAY || parsed.length === 24)) {
      return parsed.map(Number);
    }
  } catch {
    // fall through to the zeroed default below
  }
  return new Array(BUCKETS_PER_DAY).fill(0);
}

export async function getGuildStats(guildId: string): Promise<GuildStatsRow | null> {
  const db = getClient();
  if (!db) return null;
  await ensureSchema();
  const res = await db.execute({
    sql: `SELECT member_count, online_count, updated_at FROM guild_stats WHERE guild_id = ?`,
    args: [guildId],
  });
  const row = res.rows[0];
  if (!row) return null;
  return {
    memberCount: Number(row.member_count),
    onlineCount: Number(row.online_count),
    updatedAt: Number(row.updated_at),
  };
}

/** Writes a first row only if none exists yet — never clobbers a live count. */
export async function seedGuildStats(guildId: string, memberCount: number): Promise<void> {
  const db = getClient();
  if (!db) return;
  await ensureSchema();
  await db.execute({
    sql: `INSERT INTO guild_stats (guild_id, member_count, online_count, updated_at)
          VALUES (?, ?, 0, ?)
          ON CONFLICT(guild_id) DO NOTHING`,
    args: [guildId, memberCount, Date.now()],
  });
}

export async function getActivityToday(guildId: string): Promise<ActivityDailyRow> {
  const db = getClient();
  if (!db) return emptyActivity();
  await ensureSchema();
  const res = await db.execute({
    sql: `SELECT date, messages, commands, yesterday_messages, yesterday_commands, hourly_messages, hourly_voice, hourly_commands
          FROM activity_daily WHERE guild_id = ? AND date = ?`,
    args: [guildId, todayKey()],
  });
  const row = res.rows[0];
  if (!row) return emptyActivity();
  return {
    date: String(row.date),
    messages: Number(row.messages),
    commands: Number(row.commands),
    yesterdayMessages: row.yesterday_messages === null ? null : Number(row.yesterday_messages),
    yesterdayCommands: row.yesterday_commands === null ? null : Number(row.yesterday_commands),
    hourlyMessages: safeHourlyArray(row.hourly_messages),
    hourlyVoice: safeHourlyArray(row.hourly_voice),
    hourlyCommands: safeHourlyArray(row.hourly_commands),
  };
}

export interface TopMemberRow {
  userId: string;
  messageCount: number;
  vcSeconds: number;
}

/**
 * Top N members by all-time message_count for this guild, straight out of
 * the same `user_activity` table leaderboard/db.js (bot side) writes to —
 * no bot-API/TLS dependency, same cross-process handoff as guild_stats.
 * Table may not exist yet on a brand-new Turso DB the leaderboard tracker
 * hasn't touched; CREATE TABLE IF NOT EXISTS below covers that case so this
 * never throws on a guild with no recorded activity.
 */
export async function getTopMembers(guildId: string, limit = 5): Promise<TopMemberRow[]> {
  const db = getClient();
  if (!db) return [];
  try {
    await db.execute(`
      CREATE TABLE IF NOT EXISTS user_activity (
        guild_id        TEXT    NOT NULL,
        user_id         TEXT    NOT NULL,
        message_count   INTEGER NOT NULL DEFAULT 0,
        vc_seconds      INTEGER NOT NULL DEFAULT 0,
        last_message_at TEXT,
        last_vc_join_at TEXT,
        PRIMARY KEY (guild_id, user_id)
      )
    `);
    const res = await db.execute({
      sql: `SELECT user_id, message_count, vc_seconds FROM user_activity
            WHERE guild_id = ? ORDER BY message_count DESC LIMIT ?`,
      args: [guildId, limit],
    });
    return res.rows.map((r) => ({
      userId: String(r.user_id),
      messageCount: Number(r.message_count),
      vcSeconds: Number(r.vc_seconds),
    }));
  } catch (err) {
    console.error("[turso] getTopMembers failed:", (err as Error).message);
    return [];
  }
}
