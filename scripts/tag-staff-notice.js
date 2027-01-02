// One-shot script — finds every member holding the staff role who is NOT
// wearing this server's Server Tag, then posts a single notice in the given
// channel pinging just those members. Runs once and exits.
//
// Detection reuses tagrole/tag.js (the same check the live /tagrole role
// sync uses) instead of guessing at bio text, so this only flags members
// Discord itself reports as not displaying the tag.
require('dotenv').config();
const { Client, GatewayIntentBits, EmbedBuilder } = require('discord.js');
const { isWearingServerTag } = require('../tagrole/tag');

const CHANNEL_ID = '1568877959769497741';
const STAFF_ROLE_IDS = ['1318530166758047816', '1318530707341049909'];
const DEADLINE_HOURS = 6;

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
});

client.once('clientReady', async () => {
  console.log(`[tag-notice] logged in as ${client.user.tag}`);

  const channel = await client.channels.fetch(CHANNEL_ID).catch(() => null);
  if (!channel || !channel.guild) {
    console.error(`[fatal] channel ${CHANNEL_ID} not found, or not a guild channel`);
    process.exit(1);
  }
  const guild = channel.guild;

  const roles = [];
  for (const roleId of STAFF_ROLE_IDS) {
    const role = await guild.roles.fetch(roleId).catch(() => null);
    if (!role) {
      console.error(`[fatal] role ${roleId} not found in ${guild.name}`);
      process.exit(1);
    }
    roles.push(role);
  }

  const members = await guild.members.fetch().catch((err) => {
    console.error('[fatal] could not fetch members:', err.message);
    process.exit(1);
  });

  const staff = members.filter(
    (m) => !m.user.bot && STAFF_ROLE_IDS.some((roleId) => m.roles.cache.has(roleId))
  );
  const flagged = staff.filter((m) => !isWearingServerTag(m.user, guild.id));

  console.log(`[tag-notice] staff with role: ${staff.size}, not wearing tag: ${flagged.size}`);
  for (const m of flagged.values()) console.log(`  - ${m.user.tag} (${m.id})`);

  if (flagged.size === 0) {
    console.log('[tag-notice] everyone with the staff role is wearing the tag — nothing to send.');
    process.exit(0);
  }

  const mentions = flagged.map((m) => `<@${m.id}>`).join(' ');
  const roleMentions = roles.map((r) => `<@&${r.id}>`).join(' / ');
  const embed = new EmbedBuilder()
    .setTitle('⚠️ Server Tag Notice — Indian Hub Staff')
    .setColor(0xff0000)
    .setDescription(
      `You are server staff (${roleMentions}) and you are **not wearing the server tag**.\n\n` +
      `You have **${DEADLINE_HOURS} hours** to wear it or you will be **removed from staff**.\n\n` +
      `— Indian Hub Administration`
    )
    .setTimestamp();

  await channel.send({
    content: mentions,
    embeds: [embed],
    allowedMentions: { users: flagged.map((m) => m.id), roles: [] },
  });

  console.log(`[tag-notice] notice sent in #${channel.name} for ${flagged.size} member(s).`);
  process.exit(0);
});

client.login(process.env.BOT_TOKEN).catch((e) => {
  console.error('[fatal]', e.message);
  process.exit(1);
});
