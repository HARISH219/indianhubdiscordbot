'use strict';

const { EmbedBuilder } = require('discord.js');
const { COLORS } = require('./config');

const FOOTER = 'TagRole • official Server Tag roles';

function base(title, description = '') {
  const embed = new EmbedBuilder().setColor(COLORS.primary);
  if (title) embed.setTitle(`🏷️ ${String(title).slice(0, 250)}`);
  if (description) embed.setDescription(String(description).slice(0, 4000));
  embed.setFooter({ text: FOOTER }).setTimestamp();
  return embed;
}

function success(title, description = '') {
  return base(title, description).setColor(COLORS.success);
}

function error(title, description = '') {
  return base(title, description).setColor(COLORS.danger);
}

function warning(title, description = '') {
  return base(title, description).setColor(COLORS.warning);
}

function info(title, description = '') {
  return base(title, description).setColor(COLORS.info);
}

function truncate(text, max = 1000) {
  const value = String(text ?? '');
  if (value.length <= max) return value;
  if (max <= 1) return value.slice(0, max);
  return `${value.slice(0, max - 1)}…`;
}

/** Escape text placed inside inline code spans. */
function inlineCode(text, max = 40) {
  return truncate(String(text ?? '').replace(/`/g, "'"), max);
}

function formatDuration(ms) {
  const value = Math.max(0, Number(ms) || 0);
  if (value < 1000) return `${Math.round(value)}ms`;
  const totalSeconds = value / 1000;
  if (totalSeconds < 60) return `${totalSeconds.toFixed(1)}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.round(totalSeconds % 60);
  if (minutes < 60) return seconds ? `${minutes}m ${seconds}s` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

/** Discord relative timestamp, e.g. "2 minutes ago". */
function relativeTimestamp(timestamp) {
  const value = Number(timestamp);
  if (!Number.isFinite(value) || value <= 0) return 'never';
  return `<t:${Math.floor(value / 1000)}:R>`;
}

function describeSchedule(minutes) {
  const value = Number(minutes);
  if (!Number.isFinite(value) || value <= 0) return 'Off — manual scans only';
  return `Every ${value} minute${value === 1 ? '' : 's'}`;
}

module.exports = {
  FOOTER,
  base,
  success,
  error,
  warning,
  info,
  truncate,
  inlineCode,
  formatDuration,
  relativeTimestamp,
  describeSchedule,
};
