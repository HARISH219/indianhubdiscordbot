'use strict';

const { MessageFlags } = require('discord.js');
const ui = require('./ui');
const { UserError } = require('./errors');
const { ensureManager } = require('./commands');

async function handleScanButton(interaction, ctx) {
  ensureManager(interaction);
  const guild = interaction.guild;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const config = ctx.store.getGuild(guild.id);
  if (!config) throw new UserError('TagRole is not set up yet. Run `/tagrole setup` first.');

  const result = await ctx.service.scanGuild(guild, { trigger: 'manual' });
  await interaction.editReply({ embeds: [ui.scanResultEmbed(result)] });
}

async function handleCheckButton(interaction, ctx) {
  const guild = interaction.guild;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const member =
    guild.members.cache.get(interaction.user.id) ??
    (await guild.members.fetch(interaction.user.id).catch(() => null));
  if (!member) throw new UserError('I could not find your member in this server.');

  const result = await ctx.service.checkMember(guild, member);
  await interaction.editReply({ embeds: [ui.checkResultEmbed(result.member ?? member, result)] });
}

async function handleResetConfirm(interaction, ctx) {
  ensureManager(interaction);
  const guild = interaction.guild;
  const config = ctx.store.getGuild(guild.id);
  if (!config) {
    await interaction.update({ embeds: [ui.notConfiguredEmbed()], components: [] });
    return;
  }

  ctx.service.resetGuild(guild.id);
  await interaction.update({ embeds: [ui.resetDoneEmbed()], components: [] });
}

async function handleButton(interaction, ctx) {
  const id = interaction.customId;
  if (!id || !id.startsWith('tr:')) return;
  if (!interaction.guild) throw new UserError('TagRole can only be used inside a server.');

  switch (id) {
    case 'tr:status:scan':
      return handleScanButton(interaction, ctx);
    case 'tr:status:check':
      return handleCheckButton(interaction, ctx);
    case 'tr:reset:confirm':
      return handleResetConfirm(interaction, ctx);
    case 'tr:reset:cancel':
      return interaction.update({ embeds: [ui.resetCancelledEmbed()], components: [] });
    default:
      return;
  }
}

module.exports = { handleButton };
