'use strict';

const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { COLORS } = require('./config');
const theme = require('./theme');
const { countVerifications } = require('./vanity');

const TRIGGER_LABELS = {
  manual: 'Manual scan',
  setup: 'Initial setup scan',
  startup: 'Startup catch-up',
  periodic: 'Scheduled catch-up',
  enable: 'Enable scan',
  event: 'Profile update',
  join: 'Member joined',
  check: 'Manual check',
  vanity: 'Vanity verification',
};

function triggerLabel(trigger) {
  return TRIGGER_LABELS[trigger] || trigger || 'Unknown';
}

function scanLine(result) {
  const parts = [
    `**${result.checked}** checked`,
    `**${result.matched}** wearing the tag`,
    `**${result.verified || 0}** bio-verified`,
    `**${result.added}** added`,
    `**${result.removed}** removed`,
  ];
  if (result.failed) parts.push(`**${result.failed}** failed`);
  return parts.join(' • ');
}

function setupSavedEmbed(guild, config, { scan = null, scanError = null, previousRoleId = null } = {}) {
  const embed = theme
    .success(
      'TagRole is ready',
      `Members who wear **${theme.truncate(guild.name, 80)}**'s official Server Tag will now receive <@&${config.roleId}>.`,
    )
    .addFields(
      { name: 'Tag role', value: `<@&${config.roleId}>`, inline: true },
      {
        name: 'Auto-remove',
        value: config.removeWhenMissing ? 'On — removed when the tag is removed' : 'Off — members keep the role',
        inline: true,
      },
      {
        name: 'Log channel',
        value: config.logChannelId ? `<#${config.logChannelId}>` : 'Not set — use `/tagrole logs`',
        inline: true,
      },
      { name: 'Catch-up scan', value: theme.describeSchedule(config.scanIntervalMinutes), inline: true },
      {
        name: 'Initial scan',
        value: scan
          ? `${scanLine(scan)} in ${theme.formatDuration(scan.durationMs)}.`
          : `⚠️ ${scanError || 'Not run.'}`,
      },
    );

  if (previousRoleId && previousRoleId !== config.roleId) {
    embed.addFields({
      name: 'Heads up',
      value: 'You changed the tag role. The previous role was left on members who already had it — remove it manually if needed.',
    });
  }

  return embed;
}

function logsUpdatedEmbed(channel) {
  if (!channel) {
    return theme.success('Logs turned off', 'Role changes and scan summaries will no longer be posted to a log channel.');
  }
  return theme.success(
    'Log channel updated',
    `Role additions, removals, and scan summaries with changes will be posted in <#${channel.id}>.`,
  );
}

function reviewChannelUpdatedEmbed(channel) {
  if (!channel) {
    return theme.success(
      'Vanity review channel cleared',
      'New bio-vanity requests are turned off. Members can no longer run `/tagrole verify`, and previously approved members keep their verification. Open review cards already posted can still be approved or denied.',
    );
  }
  return theme.success(
    'Vanity review channel updated',
    `Members can now run \`/tagrole verify\` to ask staff to check the vanity in their bio. Requests are posted in <#${channel.id}> with **Approve** / **Deny** buttons for staff — TagRole only gives the role after a staff member approves.`,
  );
}

function notConfiguredEmbed() {
  return theme.info(
    'TagRole is not set up yet',
    'Run `/tagrole setup role:@Tag Wearer` to choose the role to give members who wear this server’s official Server Tag.\n\nOptional: run `/tagrole review_channel #staff-review` to let members request bio-vanity verification that staff approve manually.\n\nNew here? `/tagrole help` walks through the full setup.',
  );
}

function vanityCountsText(config) {
  const counts = countVerifications(config);
  const channel = config.reviewChannelId
    ? `Review channel: <#${config.reviewChannelId}>`
    : 'Review channel: not set';
  return `${channel}\n**${counts.pending}** pending • **${counts.approved}** approved • **${counts.denied}** denied`;
}

function statusEmbed(guild, config, health, cache) {
  const stats = config.stats || {};
  const lastScan = stats.lastScanAt
    ? `${theme.relativeTimestamp(stats.lastScanAt)} • **${stats.lastScanChecked || 0}** checked • **${stats.lastScanMatched || 0}** wearing • **${stats.lastScanVerified || 0}** bio-verified • **+${stats.lastScanAdded || 0} / -${stats.lastScanRemoved || 0}**${stats.lastScanFailed ? ` • **${stats.lastScanFailed}** failed` : ''} (${triggerLabel(stats.lastScanTrigger)}, ${theme.formatDuration(stats.lastScanMs || 0)})`
    : 'No scan has run yet.';

  const healthText = health.ok
    ? '✅ Ready — role, permissions, log channel and review channel look good.'
    : `⚠️ ${health.issues.map((issue) => `• ${issue}`).join('\n')}`;

  const embed = theme.base(
    'TagRole status',
    `Watching for members whose **primary server tag** is **${theme.truncate(guild.name, 80)}**, plus bio vanities approved by staff.`,
  );

  embed.addFields(
    { name: 'Status', value: config.enabled ? '🟢 Enabled' : '🔴 Disabled', inline: true },
    {
      name: 'Tag role',
      value: health.role ? `<@&${config.roleId}>` : `⚠️ Missing role \`${config.roleId}\``,
      inline: true,
    },
    { name: 'Auto-remove', value: config.removeWhenMissing ? 'On' : 'Off', inline: true },
    {
      name: 'Log channel',
      value: config.logChannelId ? `<#${config.logChannelId}>` : 'Not set',
      inline: true,
    },
    { name: 'Catch-up scan', value: theme.describeSchedule(config.scanIntervalMinutes), inline: true },
    {
      name: 'Vanity verification',
      value: theme.truncate(vanityCountsText(config), 1024),
    },
    {
      name: 'Cached snapshot',
      value: `**${cache.wearing}** wearing the tag • **${cache.verified || 0}** bio-verified • **${cache.withRole}** have the role • **${cache.eligibleWithoutRole}** waiting for a role\n-# Based on ${cache.cachedMembers} cached human member${cache.cachedMembers === 1 ? '' : 's'}; run a scan for the full picture.`,
    },
    { name: 'Last scan', value: theme.truncate(lastScan, 1024) },
    {
      name: 'Totals',
      value: `**${stats.totalAdded || 0}** roles given • **${stats.totalRemoved || 0}** removed • **${stats.totalScans || 0}** scans`,
    },
    { name: 'Health', value: theme.truncate(healthText, 1024) },
  );

  return embed;
}

function statusComponents() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('tr:status:scan').setLabel('Scan now').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('tr:status:check').setLabel('Check my tag').setStyle(ButtonStyle.Secondary),
  );
}

function tagStateText(tag) {
  switch (tag.state) {
    case 'wearing':
      return `✅ Wearing this server's tag${tag.tag ? ` — \`${theme.inlineCode(tag.tag)}\`` : ''}.`;
    case 'hidden':
      return '⚠️ This server is set as their primary guild, but the tag is hidden.';
    case 'other':
      return "ℹ️ They are displaying another server's tag.";
    default:
      return '❌ No Server Tag is active on their profile.';
  }
}

function vanityStateText(record) {
  if (!record) {
    return 'Not verified — Discord does not let bots read bio text, so staff check bio vanity manually with `/tagrole verify`.';
  }
  switch (record.status) {
    case 'approved':
      return `✅ Approved${record.reviewedBy ? ` by <@${record.reviewedBy}>` : ''} ${theme.relativeTimestamp(record.reviewedAt)}.`.replace(/\s+\.$/, '.');
    case 'pending':
      return '⏳ Waiting for staff review of the bio vanity.';
    case 'denied':
      return `❌ Denied by staff${record.reviewedBy ? ` (<@${record.reviewedBy}>)` : ''}. The member can request again if their bio changes.`;
    default:
      return 'Not verified.';
  }
}

function checkResultEmbed(member, result) {
  const { tag, action, error, roleId, hasRole, removeWhenMissing, verification } = result;
  const vanityVerified = result.vanityVerified ?? verification?.status === 'approved';
  let roleText;

  if (action === 'added') {
    roleText = `✅ Gave <@&${roleId}>.`;
  } else if (action === 'removed') {
    roleText = `➖ Removed <@&${roleId}>.`;
  } else if (action === 'failed') {
    roleText = `⚠️ Could not update <@&${roleId}>: ${theme.truncate(error || 'Unknown error', 300)}`;
  } else if (action === 'disabled') {
    roleText = `⏸️ TagRole is disabled, so no role changes were made.${roleId ? ` The configured role is <@&${roleId}>.` : ''}`;
  } else if (action === 'unconfigured') {
    roleText = '⚙️ No tag role is configured yet. Run `/tagrole setup`.';
  } else if (tag.wearing && hasRole) {
    roleText = `✅ Already has <@&${roleId}> (wearing the server tag).`;
  } else if (vanityVerified && hasRole) {
    roleText = `✅ Has <@&${roleId}> through verified bio vanity.`;
  } else if (tag.wearing && !hasRole) {
    roleText = `ℹ️ Wearing the tag but does not have <@&${roleId}> yet. Run \`/tagrole scan\` to retry.`;
  } else if (vanityVerified && !hasRole) {
    roleText = `ℹ️ Bio vanity is verified but <@&${roleId}> is missing. Run \`/tagrole scan\` to retry.`;
  } else if (hasRole && !removeWhenMissing) {
    roleText = `ℹ️ Keeps <@&${roleId}> because auto-remove is off.`;
  } else if (hasRole) {
    roleText = `ℹ️ Has <@&${roleId}> without the tag or a verified bio vanity; it will be removed on the next sync.`;
  } else {
    roleText = `— No role change needed (not wearing the tag and no verified bio vanity).${roleId ? ` The configured role is <@&${roleId}>.` : ''}`;
  }

  const embed = theme
    .base('Tag check', `Result for **${theme.truncate(member.user.username, 60)}** (<@${member.id}>).`)
    .setColor(
      action === 'failed'
        ? COLORS.danger
        : action === 'added'
          ? COLORS.success
          : tag.wearing || vanityVerified
            ? COLORS.success
            : COLORS.info,
    )
    .addFields(
      { name: 'Server tag', value: tagStateText(tag) },
      { name: 'Bio vanity', value: theme.truncate(vanityStateText(verification), 1024) },
      { name: 'Tag role', value: theme.truncate(roleText, 1024) },
    );

  return embed;
}

function scanResultEmbed(result) {
  const changed = result.added + result.removed;
  const color = result.failed ? COLORS.warning : changed ? COLORS.success : COLORS.info;
  const description = result.failed
    ? `TagRole checked **${result.checked}** members and made **${changed}** change${changed === 1 ? '' : 's'}, with **${result.failed}** failure${result.failed === 1 ? '' : 's'}.`
    : changed
      ? `TagRole checked **${result.checked}** members and made **${changed}** change${changed === 1 ? '' : 's'}.`
      : `TagRole checked **${result.checked}** members. Everyone is already in sync.`;

  const embed = theme.base('Scan complete', description).setColor(color);
  embed.addFields(
    { name: 'Checked', value: String(result.checked), inline: true },
    { name: 'Wearing the tag', value: String(result.matched), inline: true },
    { name: 'Bio-verified', value: String(result.verified || 0), inline: true },
    { name: 'Roles added', value: String(result.added), inline: true },
    { name: 'Roles removed', value: String(result.removed), inline: true },
    { name: 'Failed', value: String(result.failed), inline: true },
    { name: 'Duration', value: theme.formatDuration(result.durationMs), inline: true },
    { name: 'Trigger', value: triggerLabel(result.trigger), inline: true },
  );

  if (result.changes?.length) {
    const lines = result.changes.slice(0, 12).map((change) => {
      const sign = change.action === 'added' ? '＋' : '－';
      const tag = change.tag ? ` (tag \`${theme.inlineCode(change.tag, 8)}\`)` : '';
      return `${sign} \`${change.id}\`${tag}`;
    });
    if (result.changes.length > 12) lines.push(`…and ${result.changes.length - 12} more`);
    embed.addFields({ name: 'Changes', value: theme.truncate(lines.join('\n'), 1024) });
  }

  if (result.failures?.length) {
    const lines = result.failures.slice(0, 5).map((failure) => `• \`${failure.id}\` — ${failure.error}`);
    embed.addFields({ name: 'Errors', value: theme.truncate(lines.join('\n'), 1024) });
  }

  return embed;
}

function resetConfirmEmbed(guild, config) {
  return theme
    .warning(
      'Reset TagRole?',
      `This clears the TagRole settings for **${theme.truncate(guild.name, 80)}**, including the log channel, the vanity review channel, and every bio-vanity verification record.\n\nThe role <@&${config.roleId}> will **not** be deleted, and members who already have it will keep it. Pending review cards will stop working.\n\nRun \`/tagrole setup\` again to configure TagRole later.`,
    );
}

function resetButtons() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('tr:reset:confirm').setLabel('Reset settings').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('tr:reset:cancel').setLabel('Cancel').setStyle(ButtonStyle.Secondary),
  );
}

function resetCancelledEmbed() {
  return theme.info('Reset cancelled', 'Nothing was changed.');
}

function resetDoneEmbed() {
  return theme.success(
    'TagRole reset',
    'This server’s TagRole settings were cleared. The role and any roles already given to members were left untouched.',
  );
}

function helpEmbed(client) {
  const clientId = client?.application?.id || client?.user?.id || '';
  const invite = `https://discord.com/oauth2/authorize?client_id=${clientId}&permissions=268454912&integration_type=0&scope=bot+applications.commands`;

  return theme
    .base(
      'TagRole help',
      "TagRole gives a role to members who wear **this server's official Discord Server Tag**, and to members whose **bio vanity** has been verified by staff. The role is removed when they no longer qualify.",
    )
    .addFields(
      {
        name: 'Quick setup',
        value: [
          '**1.** Unlock **Server Tags** for this server (owner/admin on desktop: **Server Boosts** tab → **Enable Perk** on **Server Tags** — 3 Boosts; then set the tag in **Server Settings → Server Tag**).',
          '**2.** Run `/tagrole setup role:@Tag Wearer` — optionally add `log_channel:#logs`.',
          '**3.** Members turn on your tag in their **Profile settings**. TagRole reacts to profile updates in real time and catches up with periodic scans.',
          '**4.** Optional bio vanity: run `/tagrole review_channel #staff-review`. Members then run `/tagrole verify`; a staff member checks their bio and clicks **Approve** or **Deny**.',
        ].join('\n'),
      },
      {
        name: 'Commands',
        value: [
          '`/tagrole setup` — choose the tag role and options',
          '`/tagrole logs [channel]` — set or clear the log channel',
          '`/tagrole review_channel [channel]` — set or clear the bio-vanity review channel',
          '`/tagrole verify [note]` — ask staff to verify the vanity in your bio',
          '`/tagrole revoke user` — remove a member’s bio-vanity verification',
          '`/tagrole status` — settings, health, stats and quick buttons',
          '`/tagrole check [user]` — check a member and sync their role',
          '`/tagrole scan` — scan every member now',
          '`/tagrole enable` / `disable` — resume or pause automatic changes',
          '`/tagrole reset` — clear this server’s settings',
          '`/tagrole help` — this page',
        ].join('\n'),
      },
      {
        name: 'Requirements',
        value: [
          '• Bot permission: **Manage Roles**.',
          '• The bot’s highest role must sit **above** the tag role.',
          '• Enable **Server Members Intent** in the Discord Developer Portal.',
          '• Use a dedicated role: when auto-remove is on, anyone who stops qualifying loses it.',
        ].join('\n'),
      },
      {
        name: 'Bio / vanity links',
        value: 'Discord does **not** let bots read profile bio (“About Me”) text, so bio vanity cannot be detected automatically. Instead, staff verify it manually: `/tagrole verify` posts a request card with **Approve** / **Deny** buttons. Approved members keep the role until staff run `/tagrole revoke` — re-check bios from time to time.',
      },
      {
        name: 'Invite',
        value: `[Add TagRole to another server](${invite})`,
      },
    );
}

function vanityRequestCard(record) {
  const status = record.status || 'pending';
  const color = status === 'approved'
    ? COLORS.success
    : status === 'denied' || status === 'revoked'
      ? COLORS.danger
      : status === 'cancelled'
        ? COLORS.neutral
        : COLORS.warning;

  let statusText;
  if (status === 'approved') {
    statusText = `✅ Approved${record.reviewedBy ? ` by <@${record.reviewedBy}>` : ''} ${theme.relativeTimestamp(record.reviewedAt)}`.trim();
  } else if (status === 'denied') {
    statusText = `❌ Denied${record.reviewedBy ? ` by <@${record.reviewedBy}>` : ''} ${theme.relativeTimestamp(record.reviewedAt)}`.trim();
  } else if (status === 'revoked') {
    statusText = `🚫 Revoked${record.reviewedBy ? ` by <@${record.reviewedBy}>` : ''} ${theme.relativeTimestamp(record.reviewedAt)}`.trim();
  } else if (status === 'cancelled') {
    statusText = '🚫 Request cancelled';
  } else {
    statusText = '⏳ Pending staff review';
  }

  const embed = theme
    .base(
      'Vanity verification request',
      `<@${record.userId}> asks to verify that this server’s vanity is in their profile bio.\n-# Staff: open their profile and check the bio yourself — Discord does not let bots read bio text.`,
    )
    .setColor(color)
    .addFields(
      { name: 'Member', value: `<@${record.userId}> • \`${record.userId}\``, inline: false },
      { name: 'Requested', value: theme.relativeTimestamp(record.requestedAt), inline: true },
      { name: 'Note from member', value: theme.truncate(record.note || 'No note provided.', 1024) },
      { name: 'Status', value: theme.truncate(statusText, 1024) },
    );

  const components = [];
  if (status === 'pending') {
    components.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`tr:vanity:approve:${record.userId}`)
          .setLabel('Approve')
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId(`tr:vanity:deny:${record.userId}`)
          .setLabel('Deny')
          .setStyle(ButtonStyle.Danger),
      ),
    );
  }

  return { embeds: [embed], components };
}

module.exports = {
  TRIGGER_LABELS,
  triggerLabel,
  scanLine,
  setupSavedEmbed,
  logsUpdatedEmbed,
  reviewChannelUpdatedEmbed,
  notConfiguredEmbed,
  statusEmbed,
  statusComponents,
  tagStateText,
  vanityStateText,
  checkResultEmbed,
  scanResultEmbed,
  resetConfirmEmbed,
  resetButtons,
  resetCancelledEmbed,
  resetDoneEmbed,
  helpEmbed,
  vanityRequestCard,
};
