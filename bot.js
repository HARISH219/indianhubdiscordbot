// Indian Hub Discord Bot
// Runtime: Node.js 18+ (tested against v26)
// Config:  all secrets live in .env — never hardcode them here.

require('dotenv').config();

const {
  Client,
  GatewayIntentBits,
  Partials,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require('discord.js');
const { attachModeration } = require('./moderation');
const { attachTagRole } = require('./tagrole');
const { attachTagStrike } = require('./tagstrike');
const { startApiServer } = require('./api/server');
const { attachActivityTracking, recordCommand } = require('./api/activity-tracker');
const { attachLeaderboardTracking } = require('./leaderboard/tracker');

// ---------------------------------------------------------------------------
// Config — read from .env, fail fast if anything critical is missing.
// ---------------------------------------------------------------------------
const TOKEN         = process.env.BOT_TOKEN;
const ADMIN_ID      = process.env.ADMIN_ID;
const PREFIX        = process.env.PREFIX || '!';
const DASHBOARD_URL = process.env.DASHBOARD_URL || 'https://testingdashboard-two.vercel.app';
const SUPPORT_URL   = 'https://discord.gg/indianhub';

if (!TOKEN || TOKEN === 'PASTE_YOUR_BOT_TOKEN_HERE') {
  console.error('[fatal] BOT_TOKEN missing in .env');
  console.error('        Get it from https://discord.com/developers/applications -> Bot -> Reset Token');
  process.exit(1);
}

if (!ADMIN_ID || ADMIN_ID === 'PASTE_YOUR_USER_ID_HERE') {
  console.error('[fatal] ADMIN_ID missing in .env');
  console.error('        Enable Developer Mode in Discord -> right-click your name -> Copy User ID');
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,   // Privileged — enable in Developer Portal
    GatewayIntentBits.GuildMembers,     // Privileged — needed to fetch/strip roles
    GatewayIntentBits.GuildPresences,   // Privileged — needed for the dashboard's "Online" count
    GatewayIntentBits.GuildModeration,  // audit-log events (mute/kick/ban detection)
    GatewayIntentBits.GuildVoiceStates, // needed to reverse voice mute/deafen
  ],
  partials: [Partials.Channel],
});

// Attach the moderation watchdog (reason-nag + strike system + action logging).
attachModeration(client);

// Attach TagRole — auto-assigns a role to members wearing the server tag,
// registers the /tagrole slash command, and runs catch-up scans. Shares this
// same client and token; needs the GuildMembers intent (enabled above).
attachTagRole(client);

// Attach the server-tag punishment watchdog — any staff member who removes
// the Server Tag gets a 6h deadline notice in the strike channel; miss it
// and it posts a strike notice. Message-only, never touches roles.
attachTagStrike(client);

// Attach the activity tracker — feeds real "Messages Today" / "Commands
// Today" / Active Hours data to the dashboard API instead of the old
// member-count-derived placeholder numbers.
attachActivityTracking(client);

// Attach the persistent message/voice leaderboard — all-time totals per
// user, backed by Postgres (DATABASE_URL). No-ops with a console warning if
// DATABASE_URL isn't set, same fail-closed pattern as the rest of this file.
attachLeaderboardTracking(client);

// ---------------------------------------------------------------------------
// Permission helper
// isAdmin(message) — true for the owner ID set in .env, regardless of roles.
// ---------------------------------------------------------------------------
function isAdmin(message) {
  return message.author.id === ADMIN_ID;
}

// ---------------------------------------------------------------------------
// Commands
// Each entry: { description, adminOnly (optional), run(message, args) }
// ---------------------------------------------------------------------------
const commands = {
  ping: {
    description: 'Check that the bot is alive.',
    run: (message) => message.reply(`pong! (${client.ws.ping} ms)`),
  },

  hello: {
    description: 'Say hello.',
    run: (message) => message.reply('Namaste! Bot is online and running.'),
  },

  help: {
    description: 'Open the command guide and dashboard links.',
    run: (message) => {
      const embed = new EmbedBuilder()
        .setColor(0xf29a38)
        .setAuthor({
          name: 'Indian Hub Control Center',
          iconURL: client.user.displayAvatarURL(),
        })
        .setTitle('Bot Help & Moderation Tools')
        .setDescription(
          'Manage Indian Hub from Discord or open the web dashboard for the full control panel.'
        )
        .addFields(
          {
            name: 'General',
            value: [
              `\`${PREFIX}ping\` — Check bot latency`,
              `\`${PREFIX}hello\` — Confirm the bot is online`,
              `\`${PREFIX}help\` — Open this guide`,
            ].join('\n'),
            inline: false,
          },
          {
            name: 'Staff moderation',
            value: [
              '`.vcmute @member <reason>` — Voice-mute with a 10m, 30m, or 1h timer',
              '`.vcunmute @member` — End a voice mute early',
              `\`${PREFIX}history @member\` — View current-cycle and past strike batches`,
            ].join('\n'),
            inline: false,
          },
          {
            name: 'Server Tag roles',
            value: [
              '`/tagrole status` — Configuration and health',
              '`/tagrole check [member]` — Check and sync one member',
              '`/tagrole scan` — Sync the full server',
              '`/tagrole help` — Full TagRole command guide',
            ].join('\n'),
            inline: false,
          },
          ...(isAdmin(message)
            ? [{
                name: 'Owner tools',
                value: [
                  `\`${PREFIX}warnvanity\` — Run the staff vanity warning`,
                  `\`${PREFIX}admintest\` — Confirm owner access`,
                ].join('\n'),
                inline: false,
              }]
            : []),
        )
        .setFooter({ text: 'Indian Hub • Staff actions respect Discord role hierarchy' })
        .setTimestamp();

      const links = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setLabel('Open Dashboard')
          .setStyle(ButtonStyle.Link)
          .setURL(DASHBOARD_URL),
        new ButtonBuilder()
          .setLabel('Support Server')
          .setStyle(ButtonStyle.Link)
          .setURL(SUPPORT_URL),
      );

      return message.reply({ embeds: [embed], components: [links] });
    },
  },

  // Owner-only example — add admin commands below this line.
  admintest: {
    description: 'Confirm owner bypass is working.',
    adminOnly: true,
    run: (message) => message.reply(`✅ Owner confirmed. Admin ID: \`${ADMIN_ID}\``),
  },

  // ---------------------------------------------------------------------------
  // !warnvanity — checks all hardcoded staff IDs against the guild, sends a
  // channel warning mentioning everyone found, DMs each one, then DMs admin
  // a full verification report.
  // ---------------------------------------------------------------------------
  warnvanity: {
    description: 'Warn staff members to add vanity link to their bio.',
    adminOnly: true,
    run: async (message) => {

      const GUILD_ID      = '120437280438484992';
      const WARN_CHANNEL  = '1587340552741986415';
      const VANITY_LINK   = 'https://discord.gg/indianhub';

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

      await message.reply('⏳ Running vanity check, please wait...');

      // Fetch the guild.
      const guild = await client.guilds.fetch(GUILD_ID).catch(() => null);
      if (!guild) {
        return message.channel.send('❌ Could not fetch the guild. Check GUILD_ID and bot membership.');
      }

      // Fetch each member individually so we get live data, not stale cache.
      const found   = []; // { id, member }
      const missing = []; // ids not in the server

      for (const id of STAFF_IDS) {
        const member = await guild.members.fetch(id).catch(() => null);
        if (member) {
          found.push({ id, member });
        } else {
          missing.push(id);
        }
      }

      if (found.length === 0) {
        return message.channel.send('❌ None of the staff IDs were found in the server.');
      }

      // Build mention string for the channel message.
      const mentions = found.map(({ id }) => `<@${id}>`).join(' ');

      // Channel warning message.
      const channelEmbed = new EmbedBuilder()
        .setTitle('⚠️ Vanity Link Warning — Indian Hub Staff')
        .setColor(0xff0000)
        .setDescription(
          `${mentions}\n\n` +
          `You all hold the **Active Staff** role, however you have **not** added the server vanity link to your bio.\n\n` +
          `**Required link:** ${VANITY_LINK}\n\n` +
          `Please add it to your bio within **24 hours** or you will be **removed from staff**.\n\n` +
          `— Indian Hub Administration`
        )
        .setTimestamp();

      const warnChannel = await client.channels.fetch(WARN_CHANNEL).catch(() => null);
      if (!warnChannel) {
        return message.channel.send('❌ Could not fetch the warning channel. Check WARN_CHANNEL ID.');
      }

      await warnChannel.send({ embeds: [channelEmbed] });

      // DM each found member.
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
      }

      // Build admin verification report.
      const dmSentList    = dmResults.filter(r => r.dmSent).map(r => `✅ ${r.tag} (\`${r.id}\`)`).join('\n') || 'None';
      const dmFailedList  = dmResults.filter(r => !r.dmSent).map(r => `❌ ${r.tag} (\`${r.id}\`) — DMs closed`).join('\n') || 'None';
      const missingList   = missing.map(id => `❓ \`${id}\` — not in server`).join('\n') || 'None';

      const adminEmbed = new EmbedBuilder()
        .setTitle('📋 Vanity Warning — Admin Report')
        .setColor(0xff9933)
        .addFields(
          { name: `✅ DM Sent (${dmResults.filter(r => r.dmSent).length})`, value: dmSentList },
          { name: `❌ DM Failed — DMs closed (${dmResults.filter(r => !r.dmSent).length})`, value: dmFailedList },
          { name: `❓ Not in Server (${missing.length})`, value: missingList },
        )
        .setFooter({ text: `Channel warning sent in #${warnChannel.name}` })
        .setTimestamp();

      const adminUser = await client.users.fetch(ADMIN_ID).catch(() => null);
      if (adminUser) await adminUser.send({ embeds: [adminEmbed] }).catch(() => {});

      // Final reply in the command channel.
      message.channel.send(
        `✅ Done. Warned **${found.length}** members in <#${WARN_CHANNEL}>. ` +
        `DMs sent: **${dmResults.filter(r => r.dmSent).length}**. ` +
        `Check your DMs for the full report.`
      );
    },
  },
};

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------
client.once('clientReady', () => {
  console.log(`[online]  ${client.user.tag} — ${new Date().toLocaleString()}`);
  console.log(`[config]  prefix="${PREFIX}"  adminId="${ADMIN_ID}"`);
  client.user.setActivity(`${PREFIX}help`, { type: 3 });

  // Start the dashboard REST API on the same process.
  startApiServer(client);
});

client.on('messageCreate', async (message) => {
  if (message.author.bot) return;
  if (!message.content.startsWith(PREFIX)) return;

  const [name, ...args] = message.content.slice(PREFIX.length).trim().split(/\s+/);
  const command = commands[name?.toLowerCase()];
  if (!command) return;

  // Block admin-only commands from non-admins.
  if (command.adminOnly && !isAdmin(message)) {
    return message.reply('❌ You do not have permission to use this command.').catch(() => {});
  }

  try {
    await command.run(message, args);
    if (message.guild) recordCommand(message.guild.id);
  } catch (error) {
    console.error(`[error] Command "${name}" threw:`, error);
    message.reply('That command hit an error — check the console.').catch(() => {});
  }
});

client.on('error', (error) => console.error('[client error]', error));

client.login(TOKEN).catch((error) => {
  console.error('[fatal] Login failed:', error.message);
  process.exit(1);
});
