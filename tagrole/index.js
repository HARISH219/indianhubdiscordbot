'use strict';

// TagRole — merged entry point.
// Instead of creating its own Client and logging in (the standalone bot did
// that in src/index.js), this attaches onto the main bot's existing client.
// Call attachTagRole(client) once in bot.js after the client is built, the
// same way attachModeration(client) is wired.
//
// Requires on the shared client: GatewayIntentBits.Guilds and
// GatewayIntentBits.GuildMembers (bot.js already enables both).

const { Events, ActivityType, MessageFlags } = require('discord.js');
const {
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
const { recordCommand } = require('../api/activity-tracker');

function attachTagRole(client) {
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
    if (!expected) console.error('[tagrole:interaction]', err);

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
        console.error('[tagrole:interaction] Could not send error response:', replyErr.message);
      }
    }
  }

  // Register the /tagrole slash command once the client is ready. The main bot
  // may already have fired `clientReady` by the time this attaches, so cover
  // both cases: run now if ready, otherwise wait for the event.
  async function onReady() {
    if (AUTO_DEPLOY) {
      try {
        const count = await deployCommands(client);
        console.log(`[tagrole] Registered ${count} slash command(s).`);
      } catch (err) {
        console.error('[tagrole] Auto-deploy failed:', err.message);
        console.error('          Check BOT_TOKEN and CLIENT_ID, then restart.');
      }
    } else {
      console.log('[tagrole] AUTO_DEPLOY is off; slash commands not registered this start.');
    }
    service.startScheduler();
    console.log('[tagrole] TagRole attached and scheduler started.');
  }

  if (client.isReady()) {
    onReady().catch((err) => console.error('[tagrole] onReady failed:', err));
  } else {
    client.once(Events.ClientReady, () => {
      onReady().catch((err) => console.error('[tagrole] onReady failed:', err));
    });
  }

  // Route only TagRole's own interactions; leave everything else untouched so
  // the moderation ^history buttons and any other handlers still fire.
  client.on(Events.InteractionCreate, async (interaction) => {
    try {
      if (interaction.isChatInputCommand()) {
        if (interaction.commandName === TAGROLE_COMMAND_NAME) {
          await handleTagRoleCommand(interaction, ctx);
          if (interaction.guildId) recordCommand(interaction.guildId);
        }
        return;
      }
      if (interaction.isButton()) {
        const id = interaction.customId || '';
        if (!id.startsWith('tr:')) return; // not ours — moderation handles hist_* etc.
        await handleButton(interaction, ctx);
      }
    } catch (err) {
      await reportInteractionError(interaction, err);
    }
  });

  // primary_guild changes arrive as userUpdate; member role strips and joins
  // trigger re-sync so the tag role is kept accurate.
  client.on(Events.UserUpdate, (oldUser, newUser) => {
    service.handleUserUpdate(oldUser, newUser).catch((err) => console.error('[tagrole] userUpdate handler:', err));
  });

  client.on(Events.GuildMemberUpdate, (oldMember, newMember) => {
    service.handleMemberUpdate(oldMember, newMember).catch((err) => console.error('[tagrole] guildMemberUpdate handler:', err));
  });

  client.on(Events.GuildMemberAdd, (member) => {
    service.handleMemberJoin(member).catch((err) => console.error('[tagrole] guildMemberAdd handler:', err));
  });

  // Flush the store on shutdown so queued saves are not lost.
  const flushOnExit = () => { store.flush().catch(() => {}); };
  process.once('SIGINT', flushOnExit);
  process.once('SIGTERM', flushOnExit);

  return { store, service };
}

module.exports = { attachTagRole };
