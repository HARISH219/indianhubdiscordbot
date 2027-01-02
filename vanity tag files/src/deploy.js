'use strict';

const { REST, Routes } = require('discord.js');
const { TOKEN, CLIENT_ID, GUILD_ID } = require('./config');
const { buildSlashCommandJSON } = require('./commands');

async function deployCommands(client = null) {
  const token = TOKEN || process.env.DISCORD_TOKEN;
  const clientId = CLIENT_ID || client?.application?.id || client?.user?.id;

  if (!token || token === 'paste_your_bot_token_here') {
    throw new Error('DISCORD_TOKEN is missing. Copy .env.example to .env and fill it in.');
  }
  if (!clientId) {
    throw new Error('CLIENT_ID is missing. Copy .env.example to .env and fill it in.');
  }

  const rest = new REST({ version: '10' }).setToken(token);
  const route = GUILD_ID
    ? Routes.applicationGuildCommands(clientId, GUILD_ID)
    : Routes.applicationCommands(clientId);

  const data = await rest.put(route, { body: [buildSlashCommandJSON()] });
  return data.length;
}

if (require.main === module) {
  deployCommands()
    .then((count) => {
      console.log(`🏷️ Registered ${count} TagRole slash command.`);
      process.exit(0);
    })
    .catch((err) => {
      console.error('💔 Slash command deployment failed:', err.message);
      process.exit(1);
    });
}

module.exports = { deployCommands };
