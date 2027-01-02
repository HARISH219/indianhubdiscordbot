require('dotenv').config();
const { Client, GatewayIntentBits } = require('discord.js');

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once('clientReady', async () => {
  const channel = await client.channels.fetch('1322239403711529050').catch(() => null);
  if (!channel) { console.error('channel not found'); process.exit(1); }

  await channel.send('kya karre ho tumlog');
  console.log('sent');
  process.exit(0);
});

client.login(process.env.BOT_TOKEN).catch(e => { console.error(e.message); process.exit(1); });
