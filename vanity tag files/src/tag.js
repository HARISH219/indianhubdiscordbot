'use strict';

/**
 * Pure Server Tag helpers. No Discord client required, which keeps them easy
 * to unit test.
 *
 * Discord exposes a user's active Server Tag through `user.primaryGuild`:
 *   identityGuildId  -> the guild whose tag the user selected
 *   identityEnabled  -> whether the tag is actually being displayed
 *   tag              -> the 1-4 character tag text
 *
 * A member counts as wearing THIS server's tag only when the primary guild is
 * this guild AND the identity is enabled.
 */
function isWearingServerTag(user, guildId) {
  const primary = user?.primaryGuild;
  return Boolean(
    primary &&
      guildId &&
      primary.identityGuildId === guildId &&
      primary.identityEnabled === true,
  );
}

/**
 * Human-readable description of what a user's profile currently shows.
 * `state` is one of: wearing, hidden, other, none.
 */
function describeServerTag(user, guildId) {
  const primary = user?.primaryGuild ?? null;
  const tag = primary?.tag ?? null;

  if (isWearingServerTag(user, guildId)) {
    return {
      wearing: true,
      state: 'wearing',
      primaryGuild: primary,
      tag,
      message: `Wearing this server's tag${tag ? ` (${tag})` : ''}.`,
    };
  }

  if (primary && primary.identityGuildId === guildId) {
    return {
      wearing: false,
      state: 'hidden',
      primaryGuild: primary,
      tag,
      message: 'This server is selected, but its tag is currently hidden.',
    };
  }

  if (primary && primary.identityGuildId) {
    return {
      wearing: false,
      state: 'other',
      primaryGuild: primary,
      tag,
      message: "This profile is displaying another server's tag.",
    };
  }

  return {
    wearing: false,
    state: 'none',
    primaryGuild: primary,
    tag,
    message: 'No server tag is active on this profile.',
  };
}

/**
 * Decide whether a role needs to be added, removed, or left alone.
 *
 * A member qualifies by wearing this server's official Server Tag OR by having
 * a staff-approved bio vanity verification. Either one is enough to hold the
 * role; the role is only taken away when neither applies.
 */
function planRoleChange({ wearing, hasRole, removeWhenMissing, vanityVerified = false }) {
  const eligible = Boolean(wearing || vanityVerified);
  if (eligible && !hasRole) return 'add';
  if (!eligible && hasRole && removeWhenMissing) return 'remove';
  return 'none';
}

module.exports = {
  isWearingServerTag,
  describeServerTag,
  planRoleChange,
};
