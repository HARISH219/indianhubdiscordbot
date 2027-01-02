'use strict';

const {
  Client,
  GatewayIntentBits,
  Events,
  ActivityType,
  MessageFlags,
} = require('discord.js');
const {
  TOKEN,
  AUTO_DEPLOY,
  SCAN_ON_START,
  DEFAULT_SCAN_INTERVAL,
} = require('./config');
const { Store } = require('./store');
const { TagRoleService } = require('./service');
const { TAGROLE_COMMAND_NAME, handleTagRoleCommand } = require('./commands');
const { handleButton } = require('./interactions');
const { deployCommands } = require('./deploy');
const theme = require('./theme');
const { UserError } = require('./errors');

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
  allowedMentions: { parse: [], repliedUser: false },
});

const store = new Store();
const service = new TagRoleService({
  client,
  store,
  logger: console,
  scanOnStart: SCAN_ON_START,
  scanIntervalDefault: DEFAULT_SCAN_INTERVAL,
});
const ctx = {
  client,
  store,
  service,
  logger: console,
  defaultScanInterval: DEFAULT_SCAN_INTERVAL,
};

async function reportInteractionError(interaction, err) {
  const expected = err instanceof UserError;
  if (!expected) console.error('[interaction]', err);

  const payload = {
    embeds: [
      theme.error(
        expected ? 'Could not do that' : 'Something went wrong',
        expected ? err.message : 'An unexpected error occurred. Check the bot console for details.',
      ),
    ],
    components: [],
  };

  try {
    if (!interaction.isRepliable()) return;
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(payload);
    } else {
      await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
    }
  } catch (replyErr) {
    if (replyErr?.code !== 10062 && replyErr?.code !== 40060) {
      console.error('[interaction] Could not send error response:', replyErr.message);
    }
  }
}

client.once(Events.ClientReady, async () => {
  console.log('');
  console.log('  🏷️   TAGROLE  •  READY');
  console.log('  ────────────────────────────────');
  console.log(`  Logged in as ${client.user.tag}`);
  console.log(`  Serving ${client.guilds.cache.size} server(s)`);
  console.log(`  Catch-up scan on start: ${SCAN_ON_START ? 'on' : 'off'}`);
  console.log(`  Default scan interval: ${DEFAULT_SCAN_INTERVAL > 0 ? `${DEFAULT_SCAN_INTERVAL} min` : 'off'}`);
  console.log('');

  client.user.setPresence({
    activities: [{ name: '/tagrole help  •  Server Tag roles', type: ActivityType.Watching }],
    status: 'online',
  });

  if (AUTO_DEPLOY) {
    try {
      const count = await deployCommands(client);
      console.log(`[slash] Registered ${count} slash command(s).`);
    } catch (err) {
      console.error('[slash] Auto-deploy failed:', err.message);
      console.error('       Check DISCORD_TOKEN, CLIENT_ID and GUILD_ID, or run "npm run deploy".');
    }
  } else {
    console.log('[slash] AUTO_DEPLOY is off. Run "npm run deploy" after changing slash commands.');
  }

  service.startScheduler();
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === TAGROLE_COMMAND_NAME) {
        await handleTagRoleCommand(interaction, ctx);
      }
      return;
    }
    if (interaction.isButton()) {
      await handleButton(interaction, ctx);
    }
  } catch (err) {
    await reportInteractionError(interaction, err);
  }
});

// primary_guild changes arrive through GUILD_MEMBER_UPDATE; discord.js emits
// this as `userUpdate` when the nested user object changes.
client.on(Events.UserUpdate, (oldUser, newUser) => {
  service.handleUserUpdate(oldUser, newUser).catch((err) => console.error('[tagrole] userUpdate handler:', err));
});

// Catches manual role removals (the role is re-applied while the tag is worn)
// and any member update that carries a fresh user object.
client.on(Events.GuildMemberUpdate, (oldMember, newMember) => {
  service.handleMemberUpdate(oldMember, newMember).catch((err) => console.error('[tagrole] guildMemberUpdate handler:', err));
});

client.on(Events.GuildMemberAdd, (member) => {
  service.handleMemberJoin(member).catch((err) => console.error('[tagrole] guildMemberAdd handler:', err));
});

client.on(Events.GuildCreate, (guild) => {
  console.log(`[guild] Joined ${guild.name} (${guild.id}) — an admin can run /tagrole setup here.`);
});

client.on('error', (err) => console.error('[client error]', err));
client.on('warn', (warning) => console.warn('[client warn]', warning));
process.on('unhandledRejection', (err) => console.error('[unhandledRejection]', err));
process.on('uncaughtException', (err) => console.error('[uncaughtException]', err));

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[TagRole] ${signal} received — saving data and shutting down…`);
  service.stop();
  try {
    await store.flush();
  } catch {
    // Ignore flush errors on shutdown.
  }
  try {
    await client.destroy();
  } catch {
    // Ignore destroy errors on shutdown.
  }
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

if (!TOKEN || TOKEN === 'paste_your_bot_token_here') {
  console.error('');
  console.error('  💔  DISCORD_TOKEN is missing.');
  console.error('  ────────────────────────────────');
  console.error('  1. Copy .env.example to .env');
  console.error('  2. Paste your bot token and application ID');
  console.error('  3. Run: npm start');
  console.error('');
  process.exit(1);
}

client.login(TOKEN).catch((err) => {
  console.error('[login] Failed:', err.message);
  process.exit(1);
});
