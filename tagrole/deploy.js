'use strict';

const { REST, Routes } = require('discord.js');
const { TOKEN, CLIENT_ID, GUILD_ID } = require('./config');
const { buildSlashCommandJSON } = require('./commands');

async function deployCommands(client = null) {
  const token = TOKEN || process.env.BOT_TOKEN;
  const clientId = CLIENT_ID || client?.application?.id || client?.user?.id;

  if (!token) {
    throw new Error('BOT_TOKEN is missing. Set it in the bot root .env.');
  }
  if (!clientId) {
    throw new Error('CLIENT_ID is missing. Set it in the bot root .env.');
  }

  const rest = new REST({ version: '10' }).setToken(token);
  const route = GUILD_ID
    ? Routes.applicationGuildCommands(clientId, GUILD_ID)
    : Routes.applicationCommands(clientId);

  const data = await rest.put(route, { body: [buildSlashCommandJSON()] });
  return data.length;
}

module.exports = { deployCommands };
