require('dotenv').config();
const { Client, GatewayIntentBits, EmbedBuilder } = require('discord.js');

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

const TARGET_IDS = ['978347570323652671', '359747431036092417'];

client.once('clientReady', async () => {
  console.log(`[fire] logged in as ${client.user.tag}`);

  const embed = new EmbedBuilder()
    .setTitle('⚠️ Official Notice — Indian Hub Staff')
    .setColor(0xff0000)
    .setDescription(
      `Abey laude,\n\n` +
      `Dusre server ka tag laga ke kya ukhaad lega? Staff mein rehna hai toh **sirf Indian Hub ka vanity laga.**\n\n` +
      `**Required:** https://discord.gg/indianhub\n\n` +
      `Jaldi kar — warna staff se bahar.\n\n` +
      `— Indian Hub Administration`
    )
    .setTimestamp();

  for (const id of TARGET_IDS) {
    const user = await client.users.fetch(id).catch(() => null);
    if (!user) { console.log(`[skip] ${id} not found`); continue; }
    const sent = await user.send({ embeds: [embed] }).then(() => true).catch(() => false);
    console.log(`[dm] ${user.tag} — ${sent ? 'sent' : 'failed (DMs closed)'}`);
  }

  process.exit(0);
});

client.login(process.env.BOT_TOKEN).catch(e => { console.error(e.message); process.exit(1); });
