'use strict';

// TagRole config — adapted for the merged single-bot build.
// Unlike the standalone bot, this module does NOT load its own .env or own
// token. The merged bot logs in once in bot.js using BOT_TOKEN; TagRole reuses
// that same client, token, and application. We only read the few env values
// TagRole needs for slash-command registration and scan behavior.
//
//   BOT_TOKEN  — the one bot token (shared with the moderation bot)
//   CLIENT_ID  — the main application's ID, for registering /tagrole
//   GUILD_ID   — optional, register /tagrole instantly in one guild
//   plus the optional scan/deploy toggles, same names as the standalone bot.

const fs = require('node:fs');
const path = require('node:path');

// Data lives in the bot root's data/ folder, next to history.json etc.
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.resolve(ROOT, process.env.TAGROLE_DATA_DIR || 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

function parseBool(value, fallback) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  return !['false', '0', 'no', 'off'].includes(String(value).trim().toLowerCase());
}

function parseNonNegativeInt(value, fallback) {
  const parsed = Number.parseInt(String(value ?? '').trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return parsed;
}

module.exports = {
  ROOT,
  DATA_DIR,
  // One shared token — the merged bot's BOT_TOKEN.
  TOKEN: (process.env.BOT_TOKEN || '').trim(),
  CLIENT_ID: (process.env.CLIENT_ID || '').trim(),
  GUILD_ID: (process.env.GUILD_ID || '').trim(),
  AUTO_DEPLOY: parseBool(process.env.TAGROLE_AUTO_DEPLOY, true),
  SCAN_ON_START: parseBool(process.env.TAGROLE_SCAN_ON_START, true),
  DEFAULT_SCAN_INTERVAL: parseNonNegativeInt(process.env.TAGROLE_SCAN_INTERVAL_MINUTES, 30),
  COLORS: {
    primary: 0x7c5cff,
    success: 0x3ba55d,
    danger: 0xed4245,
    warning: 0xfaa61a,
    info: 0x4f9cf9,
    neutral: 0x9aa4b2,
  },
};
