'use strict';

// leaderboard/tracker.js — event wiring + in-memory batching for the
// persistent per-user message/voice leaderboard. All reads/writes go
// through leaderboard/db.js; this file owns only the hot-path handlers and
// the buffering windows that keep 58K-member guilds off the DB's back.

const db = require('./db');

const MESSAGE_COOLDOWN_MS = 3_000;
const FLUSH_INTERVAL_MS = 30_000;
const IGNORED_CHANNEL_IDS = new Set(
  (process.env.LEADERBOARD_IGNORED_CHANNELS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
);

// Map<"guildId:userId", lastMessageTimestampMs> — anti-spam cooldown only,
// never persisted. Unbounded growth isn't a real concern: one entry per
// user who has ever posted, overwritten on every qualifying message.
const cooldowns = new Map();

// Map<"guildId:userId", pendingMessageCount> — drained on every flush tick.
const messageBuffer = new Map();

// Map<"guildId:userId", joinedAtMs> — VC sessions this process has actually
// observed start. Repopulated on ready from DB for anyone already in voice
// when the bot (re)connects (see reconcileGuildVoiceState).
const vcSessions = new Map();

function key(guildId, userId) {
  return `${guildId}:${userId}`;
}

function bumpMessageCount(guildId, userId) {
  const k = key(guildId, userId);
  messageBuffer.set(k, (messageBuffer.get(k) || 0) + 1);
}

async function flush() {
  if (messageBuffer.size === 0) return;
  const snapshot = new Map(messageBuffer);
  messageBuffer.clear();
  try {
    await db.flushMessageCounts(snapshot);
  } catch (err) {
    console.error('[leaderboard] flush failed, counts re-queued:', err.message);
    // Merge back in rather than drop — a transient DB hiccup shouldn't cost
    // anyone their messages, and anything counted again next tick is fine
    // since this re-queue only restores what never made it to disk.
    for (const [k, v] of snapshot) {
      messageBuffer.set(k, (messageBuffer.get(k) || 0) + v);
    }
  }
}

function isTrackableVoiceChannel(channelId, guild) {
  if (!channelId) return false;
  if (guild.afkChannelId && channelId === guild.afkChannelId) return false;
  return true;
}

async function handleVoiceJoin(guildId, userId) {
  const now = Date.now();
  vcSessions.set(key(guildId, userId), now);
  try {
    await db.recordVcJoin(guildId, userId, new Date(now));
  } catch (err) {
    console.error('[leaderboard] recordVcJoin failed:', err.message);
  }
}

async function handleVoiceLeave(guildId, userId) {
  const k = key(guildId, userId);
  const joinedAt = vcSessions.get(k);
  vcSessions.delete(k);
  if (!joinedAt) {
    // No in-memory join time — either we never saw them join this process
    // lifetime, or the bot restarted mid-session. The next ready-time
    // reconciliation is the backstop for the latter; nothing to credit here.
    return;
  }
  const elapsedSeconds = Math.floor((Date.now() - joinedAt) / 1000);
  try {
    await db.flushVcSession(guildId, userId, elapsedSeconds);
  } catch (err) {
    console.error('[leaderboard] flushVcSession failed:', err.message);
  }
}

/**
 * Runs once per guild on startup. Two jobs:
 *  1. Anyone currently sitting in a trackable voice channel gets a fresh
 *     in-memory session started. If they already had a DB last_vc_join_at
 *     from before the restart, that gap gets credited first so the
 *     downtime isn't silently dropped from their total.
 *  2. Anyone with a stale last_vc_join_at who is NOT currently in voice
 *     left while the bot was offline. There's no record of their actual
 *     leave time, so the elapsed time is credited up to "now" — an
 *     approximation that can overcount by however long the bot stayed down
 *     after they actually left. Accepted tradeoff: the alternative
 *     (crediting nothing) silently loses real VC time on every restart.
 */
async function reconcileGuildVoiceState(guild) {
  const stale = await db.getStaleVcSessions(guild.id);
  const staleByUser = new Map(stale.map((r) => [r.user_id, new Date(r.last_vc_join_at).getTime()]));
  const now = Date.now();

  for (const [, voiceState] of guild.voiceStates.cache) {
    if (!isTrackableVoiceChannel(voiceState.channelId, guild)) continue;
    const userId = voiceState.id;
    const previousJoin = staleByUser.get(userId);
    staleByUser.delete(userId);

    if (previousJoin) {
      await db.flushVcSession(guild.id, userId, Math.floor((now - previousJoin) / 1000));
    }
    vcSessions.set(key(guild.id, userId), now);
    await db.recordVcJoin(guild.id, userId, new Date(now));
  }

  // Whatever's left in staleByUser left voice while the bot was offline.
  for (const [userId, joinedAt] of staleByUser) {
    await db.flushVcSession(guild.id, userId, Math.floor((now - joinedAt) / 1000));
  }
}

function attachLeaderboardTracking(client) {
  if (!db.isConfigured()) {
    console.warn('[leaderboard] DATABASE_URL not set — leaderboard tracking disabled.');
    return;
  }

  db.ensureSchema().catch((err) => console.error('[leaderboard] schema init failed:', err.message));

  // ── Messages ─────────────────────────────────────────────────────────
  client.on('messageCreate', (message) => {
    if (!message.guild) return;
    if (message.author.bot) return;
    if (message.webhookId) return;
    if (IGNORED_CHANNEL_IDS.has(message.channelId)) return;

    const k = key(message.guild.id, message.author.id);
    const now = Date.now();
    const last = cooldowns.get(k) || 0;
    if (now - last < MESSAGE_COOLDOWN_MS) return;
    cooldowns.set(k, now);

    bumpMessageCount(message.guild.id, message.author.id);
  });

  const flushTimer = setInterval(() => { flush().catch(() => {}); }, FLUSH_INTERVAL_MS);
  flushTimer.unref();
  process.on('beforeExit', () => { flush().catch(() => {}); });

  // ── Voice ────────────────────────────────────────────────────────────
  client.on('voiceStateUpdate', (oldState, newState) => {
    const guild = newState.guild;
    const wasActive = isTrackableVoiceChannel(oldState.channelId, guild);
    const isActive = isTrackableVoiceChannel(newState.channelId, guild);
    const userId = newState.id;

    if (!wasActive && isActive) {
      handleVoiceJoin(guild.id, userId).catch(() => {});
    } else if (wasActive && !isActive) {
      handleVoiceLeave(guild.id, userId).catch(() => {});
    }
    // wasActive === isActive: either a channel switch between two
    // trackable channels, or a mute/deafen toggle with no channel change —
    // the session continues uninterrupted, nothing to write.
  });

  // ── Restart safety ───────────────────────────────────────────────────
  client.once('clientReady', async () => {
    for (const [, guild] of client.guilds.cache) {
      await reconcileGuildVoiceState(guild).catch((err) =>
        console.error(`[leaderboard] voice reconciliation failed for ${guild.id}:`, err.message)
      );
    }
  });

  console.log('[leaderboard] tracker attached — messages, voice time, restart-safe.');
}

module.exports = { attachLeaderboardTracking };
