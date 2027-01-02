'use strict';

const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');

const ROOT = path.resolve(__dirname, '..');
dotenv.config({ path: path.join(ROOT, '.env') });

const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR || 'data');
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
  TOKEN: (process.env.DISCORD_TOKEN || '').trim(),
  CLIENT_ID: (process.env.CLIENT_ID || '').trim(),
  GUILD_ID: (process.env.GUILD_ID || '').trim(),
  AUTO_DEPLOY: parseBool(process.env.AUTO_DEPLOY, true),
  SCAN_ON_START: parseBool(process.env.SCAN_ON_START, true),
  DEFAULT_SCAN_INTERVAL: parseNonNegativeInt(process.env.SCAN_INTERVAL_MINUTES, 30),
  COLORS: {
    primary: 0x7c5cff,
    success: 0x3ba55d,
    danger: 0xed4245,
    warning: 0xfaa61a,
    info: 0x4f9cf9,
    neutral: 0x9aa4b2,
  },
};
