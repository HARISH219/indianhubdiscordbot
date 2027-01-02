-- leaderboard/schema.sql — persistent per-user activity leaderboard.
-- Turso (libSQL) — SQLite dialect. Applied automatically by
-- leaderboard/db.js on first use (CREATE TABLE IF NOT EXISTS), kept here
-- as the reference copy and for manual `turso db shell <db> < schema.sql`.
--
-- One row per (guild, user), all-time totals. Distinct from
-- api/activity-tracker.js's data/activity-stats.json, which only tracks
-- "today"'s counters for the Overview page and resets at UTC midnight.
--
-- Timestamps are stored as ISO-8601 TEXT (JS `Date.toISOString()`) rather
-- than a native timestamp type — SQLite/libSQL has none, and TEXT keeps
-- them readable in the Turso web shell and trivially round-trippable with
-- `new Date(value)` on the Node side.

CREATE TABLE IF NOT EXISTS user_activity (
  guild_id        TEXT    NOT NULL,
  user_id         TEXT    NOT NULL,
  message_count   INTEGER NOT NULL DEFAULT 0,
  vc_seconds      INTEGER NOT NULL DEFAULT 0,
  last_message_at TEXT,
  -- Set the moment a join is observed, cleared the moment a matching leave
  -- is observed. A non-null value found on bot startup means the process
  -- went down mid-session for that user — see tracker.js reconciliation.
  last_vc_join_at TEXT,
  PRIMARY KEY (guild_id, user_id)
);

-- Drives both the "messages" leaderboard ORDER BY and the per-user rank
-- window function without a full table scan.
CREATE INDEX IF NOT EXISTS idx_user_activity_guild_messages
  ON user_activity (guild_id, message_count DESC);

-- Same, for the "voice time" leaderboard.
CREATE INDEX IF NOT EXISTS idx_user_activity_guild_vc
  ON user_activity (guild_id, vc_seconds DESC);
