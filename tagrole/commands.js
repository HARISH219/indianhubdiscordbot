'use strict';

const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
  ChannelType,
  InteractionContextType,
} = require('discord.js');
const theme = require('./theme');
const ui = require('./ui');
const { UserError } = require('./errors');

const TAGROLE_COMMAND_NAME = 'tagrole';

const LOG_CHANNEL_TYPES = [
  ChannelType.GuildText,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildVoice,
  ChannelType.GuildStageVoice,
];

function buildSlashCommand() {
  return new SlashCommandBuilder()
    .setName(TAGROLE_COMMAND_NAME)
    .setDescription('Reward members who wear this server’s official Server Tag.')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((sub) =>
      sub
        .setName('setup')
        .setDescription('Choose the role and options for Server Tag wearers.')
        .addRoleOption((option) =>
          option
            .setName('role')
            .setDescription('Dedicated role to give members who wear this server’s tag')
            .setRequired(true),
        )
        .addChannelOption((option) =>
          option
            .setName('log_channel')
            .setDescription('Channel for role change and scan logs (omit to keep current)')
            .addChannelTypes(...LOG_CHANNEL_TYPES),
        )
        .addBooleanOption((option) =>
          option
            .setName('remove_when_missing')
            .setDescription('Remove the role when the member stops wearing the tag (default on)'),
        )
        .addIntegerOption((option) =>
          option
            .setName('scan_interval')
            .setDescription('Catch-up scan interval in minutes; 0 disables (5-1440)')
            .setMinValue(0)
            .setMaxValue(1440),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('logs')
        .setDescription('Set or clear the channel where TagRole posts logs.')
        .addChannelOption((option) =>
          option
            .setName('channel')
            .setDescription('Log channel; omit to turn logging off for this server')
            .addChannelTypes(...LOG_CHANNEL_TYPES),
        ),
    )
    .addSubcommand((sub) =>
      sub.setName('status').setDescription('Show settings, health, cached tag counts, and scan stats.'),
    )
    .addSubcommand((sub) =>
      sub
        .setName('check')
        .setDescription('Check a member’s Server Tag and sync their role.')
        .addUserOption((option) =>
          option.setName('user').setDescription('Member to check (Manage Server required to check others)'),
        ),
    )
    .addSubcommand((sub) =>
      sub.setName('scan').setDescription('Scan every member now and sync the Server Tag role.'),
    )
    .addSubcommand((sub) =>
      sub.setName('enable').setDescription('Resume automatic role changes and run a catch-up scan.'),
    )
    .addSubcommand((sub) =>
      sub.setName('disable').setDescription('Pause automatic role changes without removing roles.'),
    )
    .addSubcommand((sub) =>
      sub.setName('reset').setDescription('Clear this server’s TagRole settings.'),
    )
    .addSubcommand((sub) =>
      sub.setName('help').setDescription('Show setup steps, commands, and important limitations.'),
    );
}

function buildSlashCommandJSON() {
  return buildSlashCommand().toJSON();
}

function hasManageGuild(interaction) {
  const permissions = interaction.memberPermissions ?? interaction.member?.permissions;
  return Boolean(permissions?.has?.(PermissionFlagsBits.ManageGuild));
}

function ensureManager(interaction) {
  if (!hasManageGuild(interaction)) {
    throw new UserError('You need the **Manage Server** permission to use that.');
  }
}

function requireGuild(interaction) {
  if (!interaction.guild) throw new UserError('TagRole can only be used inside a server.');
  return interaction.guild;
}

async function resolveRole(guild, option) {
  if (!option) return null;
  if (guild.roles?.cache?.has(option.id)) return guild.roles.cache.get(option.id);
  return (await guild.roles?.fetch?.(option.id).catch(() => null)) ?? null;
}

async function resolveLogChannel(guild, option) {
  if (!option) return null;
  if (guild.channels?.cache?.has(option.id)) return guild.channels.cache.get(option.id);
  return (await guild.channels?.fetch?.(option.id).catch(() => null)) ?? null;
}

async function handleSetup(interaction, guild, ctx) {
  ensureManager(interaction);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const previous = ctx.store.getGuild(guild.id);

  const roleOption = interaction.options.getRole('role', true);
  const role = await resolveRole(guild, roleOption);
  if (!role) throw new UserError('That role no longer exists. Pick another role.');

  const logOption = interaction.options.getChannel('log_channel');
  let logChannel = null;
  let logChannelId = previous?.logChannelId ?? null;
  if (logOption) {
    logChannel = await resolveLogChannel(guild, logOption);
    if (!logChannel) throw new UserError('That log channel no longer exists. Pick another channel.');
    logChannelId = logChannel.id;
  }

  const removeWhenMissing =
    interaction.options.getBoolean('remove_when_missing') ?? previous?.removeWhenMissing ?? true;
  const scanIntervalMinutes =
    interaction.options.getInteger('scan_interval') ?? previous?.scanIntervalMinutes ?? ctx.defaultScanInterval;

  await ctx.service.validateSetup(guild, { role, logChannel, scanIntervalMinutes });

  const config = ctx.service.configureGuild(guild, {
    role,
    logChannelId,
    removeWhenMissing,
    scanIntervalMinutes,
  });

  let scan = null;
  let scanError = null;
  try {
    scan = await ctx.service.scanGuild(guild, { trigger: 'setup', fresh: true });
  } catch (err) {
    if (err instanceof UserError) {
      scanError = err.message;
    } else {
      scanError = 'The initial scan failed. Run `/tagrole scan` to try again.';
      ctx.logger?.error?.('[tagrole] Setup scan failed:', err);
    }
  }

  await interaction.editReply({
    embeds: [
      ui.setupSavedEmbed(guild, config, {
        scan,
        scanError,
        previousRoleId: previous?.roleId ?? null,
      }),
    ],
  });
}

async function handleLogs(interaction, guild, ctx) {
  ensureManager(interaction);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const config = ctx.store.getGuild(guild.id);
  if (!config) throw new UserError('TagRole is not set up yet. Run `/tagrole setup` first.');

  const channelOption = interaction.options.getChannel('channel');
  if (!channelOption) {
    ctx.service.updateLogChannel(guild.id, null);
    await interaction.editReply({ embeds: [ui.logsUpdatedEmbed(null)] });
    return;
  }

  const channel = await resolveLogChannel(guild, channelOption);
  if (!channel) throw new UserError('That channel no longer exists. Pick another channel.');
  ctx.service.validateLogChannel(guild, channel);
  ctx.service.updateLogChannel(guild.id, channel.id);
  await interaction.editReply({ embeds: [ui.logsUpdatedEmbed(channel)] });
}

async function handleStatus(interaction, guild, ctx) {
  ensureManager(interaction);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const config = ctx.store.getGuild(guild.id);
  if (!config) {
    await interaction.editReply({ embeds: [ui.notConfiguredEmbed()] });
    return;
  }

  const health = ctx.service.describeHealth(guild, config);
  const cache = ctx.service.cacheSummary(guild, config);
  await interaction.editReply({
    embeds: [ui.statusEmbed(guild, config, health, cache)],
    components: [ui.statusComponents()],
  });
}

async function handleCheck(interaction, guild, ctx) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const target = interaction.options.getUser('user') ?? interaction.user;
  if (target.id !== interaction.user.id) ensureManager(interaction);

  if (target.bot) {
    await interaction.editReply({
      embeds: [theme.info('Bots don’t wear tags', 'TagRole only checks human members, so no role changes were made.')],
    });
    return;
  }

  const member =
    guild.members.cache.get(target.id) ?? (await guild.members.fetch(target.id).catch(() => null));
  if (!member) throw new UserError('That user is not a member of this server.');

  const result = await ctx.service.checkMember(guild, member);
  await interaction.editReply({ embeds: [ui.checkResultEmbed(result.member ?? member, result)] });
}

async function handleScan(interaction, guild, ctx) {
  ensureManager(interaction);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const config = ctx.store.getGuild(guild.id);
  if (!config) throw new UserError('TagRole is not set up yet. Run `/tagrole setup` first.');

  const result = await ctx.service.scanGuild(guild, { trigger: 'manual' });
  await interaction.editReply({ embeds: [ui.scanResultEmbed(result)] });
}

async function handleEnable(interaction, guild, ctx) {
  ensureManager(interaction);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const config = ctx.store.getGuild(guild.id);
  if (!config) throw new UserError('TagRole is not set up yet. Run `/tagrole setup` first.');

  const role = await resolveRole(guild, { id: config.roleId });
  if (!role) throw new UserError('The configured role no longer exists. Run `/tagrole setup` again.');
  await ctx.service.validateRole(guild, role);

  ctx.service.updateEnabled(guild.id, true);

  let scan = null;
  let scanError = null;
  try {
    scan = await ctx.service.scanGuild(guild, { trigger: 'enable', fresh: true });
  } catch (err) {
    if (err instanceof UserError) {
      scanError = err.message;
    } else {
      scanError = 'The catch-up scan failed. Run `/tagrole scan` to try again.';
      ctx.logger?.error?.('[tagrole] Enable scan failed:', err);
    }
  }

  const embed = theme
    .success('TagRole enabled', `Automatic role changes are active again for <@&${config.roleId}>.`)
    .addFields({
      name: 'Catch-up scan',
      value: scan
        ? `${ui.scanLine(scan)} in ${theme.formatDuration(scan.durationMs)}.`
        : `⚠️ ${scanError || 'Not run.'}`,
    });

  await interaction.editReply({ embeds: [embed] });
}

async function handleDisable(interaction, guild, ctx) {
  ensureManager(interaction);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const config = ctx.store.getGuild(guild.id);
  if (!config) throw new UserError('TagRole is not set up yet. Run `/tagrole setup` first.');

  ctx.service.updateEnabled(guild.id, false);
  await interaction.editReply({
    embeds: [
      theme.success(
        'TagRole disabled',
        `Automatic role changes are paused. Members keep <@&${config.roleId}> until you enable TagRole again. No roles were removed.`,
      ),
    ],
  });
}

async function handleReset(interaction, guild, ctx) {
  ensureManager(interaction);

  const config = ctx.store.getGuild(guild.id);
  if (!config) {
    await interaction.reply({ embeds: [ui.notConfiguredEmbed()], flags: MessageFlags.Ephemeral });
    return;
  }

  await interaction.reply({
    embeds: [ui.resetConfirmEmbed(guild, config)],
    components: [ui.resetButtons()],
    flags: MessageFlags.Ephemeral,
  });
}

async function handleHelp(interaction, _guild, ctx) {
  await interaction.reply({
    embeds: [ui.helpEmbed(ctx.client)],
    flags: MessageFlags.Ephemeral,
  });
}

async function handleTagRoleCommand(interaction, ctx) {
  const guild = requireGuild(interaction);
  const subcommand = interaction.options.getSubcommand(true);

  switch (subcommand) {
    case 'setup':
      return handleSetup(interaction, guild, ctx);
    case 'logs':
      return handleLogs(interaction, guild, ctx);
    case 'status':
      return handleStatus(interaction, guild, ctx);
    case 'check':
      return handleCheck(interaction, guild, ctx);
    case 'scan':
      return handleScan(interaction, guild, ctx);
    case 'enable':
      return handleEnable(interaction, guild, ctx);
    case 'disable':
      return handleDisable(interaction, guild, ctx);
    case 'reset':
      return handleReset(interaction, guild, ctx);
    case 'help':
      return handleHelp(interaction, guild, ctx);
    default:
      throw new UserError('Unknown TagRole subcommand.');
  }
}

module.exports = {
  TAGROLE_COMMAND_NAME,
  LOG_CHANNEL_TYPES,
  buildSlashCommand,
  buildSlashCommandJSON,
  hasManageGuild,
  ensureManager,
  handleTagRoleCommand,
};
