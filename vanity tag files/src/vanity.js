'use strict';

/**
 * Pure helpers for staff-reviewed bio vanity verification.
 *
 * Discord does not expose profile bio ("About Me") text to bots, so a member
 * qualifies through bio vanity only after a staff member approves their
 * request. Records live in the guild config under `verifications[userId]`:
 *   { status: 'pending' | 'approved' | 'denied', note, requestedAt,
 *     reviewedAt, reviewedBy, channelId, messageId }
 */

function getVerification(config, userId) {
  if (!config || !userId || !config.verifications) return null;
  if (!Object.prototype.hasOwnProperty.call(config.verifications, userId)) return null;
  return config.verifications[userId] ?? null;
}

function isVanityVerified(config, userId) {
  return getVerification(config, userId)?.status === 'approved';
}

function countVerifications(config) {
  const counts = { pending: 0, approved: 0, denied: 0 };
  for (const record of Object.values(config?.verifications ?? {})) {
    if (record && Object.prototype.hasOwnProperty.call(counts, record.status)) {
      counts[record.status] += 1;
    }
  }
  return counts;
}

module.exports = {
  getVerification,
  isVanityVerified,
  countVerifications,
};
