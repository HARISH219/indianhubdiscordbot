'use strict';

// api/activity-tracker.js — real counters behind "Messages Today",
// "Commands Today", and the Active Hours chart on the dashboard.
//
// No database: the bot IS the source of truth, same pattern as history.json
// and vcmutes.json. Counters live in memory for cheap increments on every
// message/command and flush to disk on a timer, so a crash loses at most
// FLUSH_INTERVAL_MS of today's count, never the running total.
//
// One record per guild, keyed by UTC date. The record rolls over the first
// time it's touched after midnight UTC, carrying the prior day's totals into
// yesterdayMessages/yesterdayCommands so the API can report a real "vs.
// yesterday" percentage instead of a hardcoded one.

const fs = require('node:fs');
const path = require('node:path');
const turso = require('./turso');

const STATS_FILE = path.join(__dirname, '..', 'data', 'activity-stats.json');
const FLUSH_INTERVAL_MS = 10_000;
const HOURS = 24;

let stats = {}; // guildId -> record
let dirty = false;

function todayKey() {
  return new Date().toISOString().slice(0, 10); // YYYY-MM-DD, UTC
}

function emptyHourly() {
  return new Array(HOURS).fill(0);
}

function load() {
  try {
    stats = JSON.parse(fs.readFileSync(STATS_FILE, 'utf8'));
  } catch {
    stats = {};
  }
}

function flush() {
  if (!dirty) return;
  dirty = false;
  try {
    fs.mkdirSync(path.dirname(STATS_FILE), { recursive: true });
    fs.writeFileSync(STATS_FILE, JSON.stringify(stats, null, 2));
  } catch (err) {
    console.error('[activity] failed to write activity-stats.json:', err.message);
  }

  // Mirror every guild's today record into Turso — this is what the
  // dashboard reads. No-op (resolves false) when TURSO_DATABASE_URL isn't
  // set; the local JSON file above stays the only store in that case.
  if (turso.HAS_TURSO) {
    for (const [guildId, rec] of Object.entries(stats)) {
      turso.upsertActivityDaily(guildId, rec).catch(() => {});
    }
  }
}

/** Push live member/online counts for every guild the bot can see right now. */
function pushGuildStats(client) {
  if (!turso.HAS_TURSO) return;
  for (const [guildId, guild] of client.guilds.cache) {
    const onlineCount = guild.members.cache.filter(
      (m) => m.presence?.status && m.presence.status !== 'offline'
    ).size;
    turso.upsertGuildStats(guildId, guild.memberCount, onlineCount).catch(() => {});
  }
}

/** Get today's record for a guild, rolling it over at the UTC date boundary. */
function record(guildId) {
  const date = todayKey();
  const existing = stats[guildId];
  if (existing && existing.date === date) return existing;

  stats[guildId] = {
    date,
    messages: 0,
    commands: 0,
    // null until we've actually seen a prior day roll over — never fabricated.
    yesterdayMessages: existing ? existing.messages : null,
    yesterdayCommands: existing ? existing.commands : null,
    hourlyMessages: emptyHourly(),
    hourlyVoice: emptyHourly(),
  };
  dirty = true;
  return stats[guildId];
}

function recordMessage(guildId) {
  if (!guildId) return;
  const rec = record(guildId);
  rec.messages += 1;
  rec.hourlyMessages[new Date().getUTCHours()] += 1;
  dirty = true;
}

function recordCommand(guildId) {
  if (!guildId) return;
  const rec = record(guildId);
  rec.commands += 1;
  dirty = true;
}

function recordVoiceJoin(guildId) {
  if (!guildId) return;
  const rec = record(guildId);
  rec.hourlyVoice[new Date().getUTCHours()] += 1;
  dirty = true;
}

function pctChange(today, yesterday) {
  if (yesterday === null || yesterday === undefined) return null;
  if (yesterday === 0) return today > 0 ? 100 : 0;
  return Math.round(((today - yesterday) / yesterday) * 100);
}

/** Snapshot for the API — always today's shape, even right after a rollover. */
function getStats(guildId) {
  const rec = record(guildId);
  return {
    messagesToday: rec.messages,
    commandsToday: rec.commands,
    messagesTrendPct: pctChange(rec.messages, rec.yesterdayMessages),
    commandsTrendPct: pctChange(rec.commands, rec.yesterdayCommands),
    hourlyMessages: rec.hourlyMessages.slice(),
    hourlyVoice: rec.hourlyVoice.slice(),
  };
}

function attachActivityTracking(client) {
  load();

  // Independent listener — fires regardless of whether bot.js/moderation.js
  // also handle the message, so every real message counts exactly once here.
  client.on('messageCreate', (message) => {
    if (!message.guild) return;
    if (message.author.bot) return;
    recordMessage(message.guild.id);
  });

  // Counts joins/switches into a voice channel as one activity tick for the
  // chart's VC series. Not "currently in voice" — that's already served live
  // by guild.members.cache in the overview route.
  client.on('voiceStateUpdate', (oldState, newState) => {
    if (!newState.channelId) return;
    if (newState.channelId === oldState.channelId) return;
    recordVoiceJoin(newState.guild.id);
  });

  const flushTimer = setInterval(flush, FLUSH_INTERVAL_MS);
  flushTimer.unref();
  process.on('beforeExit', flush);

  if (turso.HAS_TURSO) {
    turso.ensureSchema();
    // Guild cache is empty until the gateway connects — seed right after
    // that instead of on attach (which runs before client.login()).
    const seed = () => pushGuildStats(client);
    if (client.isReady()) seed();
    else client.once('clientReady', seed);
    const statsTimer = setInterval(() => pushGuildStats(client), FLUSH_INTERVAL_MS);
    statsTimer.unref();
  }

  console.log('[activity] tracker attached — counting messages, commands, voice joins.');
}

module.exports = { attachActivityTracking, recordCommand, getStats };
