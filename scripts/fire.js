// One-shot script — runs the vanity warning and exits.
require('dotenv').config();

const { Client, GatewayIntentBits, EmbedBuilder } = require('discord.js');

const TOKEN      = process.env.BOT_TOKEN;
const ADMIN_ID   = process.env.ADMIN_ID;
const GUILD_ID   = '120437280438484992';
const WARN_CHANNEL = '1587340552741986415';
const VANITY_LINK  = 'https://discord.gg/indianhub';

const STAFF_IDS = [
  '1110951962104582235',
  '1542588256955277372',
  '1461677731652567114',
  '1415732668196323418',
  '1580874084273885227',
  '1192499956280475768',
  '1551123023770423316',
  '1150038665926549636',
  '1474051172833689732',
  '1567128409967165550',
  '1566724200268308541',
  '1566519586818490574',
  '1556252380394430585',
  '1471811212902662195',
  '1511654982389334040',
  '1581340661951766671',
  '1288206149388075012',
  '1483744587246862469',
  '1341698299492696130',
  '1550836050702639128',
  '1563104894905229407',
  '1536429978961576016',
  '1444905402608386089',
  '1308061637617385503',
  '1587196588273700905',
];

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once('clientReady', async () => {
  console.log(`[fire] logged in as ${client.user.tag}`);

  const guild = await client.guilds.fetch(GUILD_ID).catch(() => null);
  if (!guild) { console.error('[fatal] guild not found'); process.exit(1); }

  const found   = [];
  const missing = [];

  for (const id of STAFF_IDS) {
    const member = await guild.members.fetch(id).catch(() => null);
    if (member) found.push({ id, member });
    else missing.push(id);
  }

  console.log(`[fire] found ${found.length}, missing ${missing.length}`);

  const mentions = found.map(({ id }) => `<@${id}>`).join(' ');

  const channelEmbed = new EmbedBuilder()
    .setTitle('⚠️ Vanity Link Warning — Indian Hub Staff')
    .setColor(0xff0000)
    .setDescription(
      `${mentions}\n\n` +
      `You all hold the **Active Staff** role, however you have **not** added the server vanity link to your bio.\n\n` +
      `**Required link:** ${VANITY_LINK}\n\n` +
      `Please add it within **24 hours** or you will be **removed from staff**.\n\n` +
      `— Indian Hub Administration`
    )
    .setTimestamp();

  const warnChannel = await client.channels.fetch(WARN_CHANNEL).catch(() => null);
  if (!warnChannel) { console.error('[fatal] warn channel not found'); process.exit(1); }

  await warnChannel.send({ embeds: [channelEmbed] });
  console.log('[fire] channel warning sent');

  const dmResults = [];
  for (const { id, member } of found) {
    const dmEmbed = new EmbedBuilder()
      .setTitle('⚠️ Vanity Link Required — Indian Hub')
      .setColor(0xff0000)
      .setDescription(
        `Hey ${member.user.username},\n\n` +
        `You have the **Active Staff** role in **Indian Hub**, but you have not added the server vanity link to your bio.\n\n` +
        `**Required link:** ${VANITY_LINK}\n\n` +
        `Please add it within **24 hours** or you will be **removed from staff**.\n\n` +
        `— Indian Hub Administration`
      )
      .setTimestamp();

    const sent = await member.user.send({ embeds: [dmEmbed] }).then(() => true).catch(() => false);
    dmResults.push({ id, tag: member.user.tag, dmSent: sent });
    console.log(`[dm] ${member.user.tag} — ${sent ? 'sent' : 'failed (DMs closed)'}`);
  }

  const dmSentList   = dmResults.filter(r => r.dmSent).map(r => `✅ ${r.tag} (\`${r.id}\`)`).join('\n') || 'None';
  const dmFailedList = dmResults.filter(r => !r.dmSent).map(r => `❌ ${r.tag} (\`${r.id}\`) — DMs closed`).join('\n') || 'None';
  const missingList  = missing.map(id => `❓ \`${id}\` — not in server`).join('\n') || 'None';

  const adminEmbed = new EmbedBuilder()
    .setTitle('📋 Vanity Warning — Admin Report')
    .setColor(0xff9933)
    .addFields(
      { name: `✅ DM Sent (${dmResults.filter(r => r.dmSent).length})`, value: dmSentList },
      { name: `❌ DM Failed (${dmResults.filter(r => !r.dmSent).length})`, value: dmFailedList },
      { name: `❓ Not in Server (${missing.length})`, value: missingList },
    )
    .setTimestamp();

  const adminUser = await client.users.fetch(ADMIN_ID).catch(() => null);
  if (adminUser) await adminUser.send({ embeds: [adminEmbed] }).catch(() => {});
  console.log('[fire] admin report sent');

  process.exit(0);
});

client.login(TOKEN).catch(e => { console.error('[fatal]', e.message); process.exit(1); });
