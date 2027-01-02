// One-shot script — resolves each display name Sam pasted (copied from
// Discord mention chips as plain text) to a real member, then posts the
// activity warning in the target channel with real <@id> pings.
// Runs once, reports resolution, sends, and exits.
require('dotenv').config();
const { Client, GatewayIntentBits } = require('discord.js');

const GUILD_ID   = '120437280438484992';
const CHANNEL_ID = '1547320929493983232';

const GROUPS = {
  trial: ['𝐍𝐚𝐦𝐚𝐧𝟗𝟎𝟗', 'ꜱ ᴏ ᴍ ᴜ', 'Dreww🧋'],
  staff: [
    'xxmonsterlxx', 'w.xaynnn', 'theoxygen', 'Adhu 꽃!', 'clawwjoseph', 'Athexx',
    'gamercorecore', 'benjitrax.020', 'life.fantom', 'd1spair..2006', 'dripzoro_thelostone',
    'Elicia🌸', 'harshh_xx.01', 'getsanghar', 'Invincible_vk', 'Jangli Suar', 'themanasgaming',
    'Miyukiii~', 'vaelornix', 'ik_gooning', 'avin.ji', 'prince_5919', 'luxcifer.asf', '.nukers.',
    'Rogue', 'SANDMAN', 'shourya_11', 'headhunters617', 'defaulter01_17934', 'yourmeow222',
    'Zêkrðmê', 'exquisite_hare_74831', 'teraforms', 'rev', 'sexpings', 'spider man', 'luv4eva.xo',
    '𝓐𝓶𝓫𝓮𝓻 🦋', 'sabhyabeast', 'cosmicxcreation',
  ],
  girl: ['aira._v', 'chashmishhhmomosss', 'fitoor_10', '.shy1ophelia'],
  needsActivity: ['𝕽𝖚𝖕𝖆𝖞𝖆𝖓 (𝕸𝖔𝖌𝖌𝖊𝖉)🥀'],
};

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
});

function resolve(members, name) {
  const lower = name.toLowerCase();
  for (const m of members.values()) {
    if (m.displayName === name) return m;
  }
  for (const m of members.values()) {
    if (m.user.username === name || m.user.globalName === name) return m;
  }
  for (const m of members.values()) {
    if (
      m.displayName.toLowerCase() === lower ||
      m.user.username.toLowerCase() === lower ||
      (m.user.globalName && m.user.globalName.toLowerCase() === lower)
    ) return m;
  }
  return null;
}

client.once('clientReady', async () => {
  console.log(`[staff-warning] logged in as ${client.user.tag}`);

  const guild = await client.guilds.fetch(GUILD_ID).catch(() => null);
  if (!guild) { console.error('[fatal] guild not found'); process.exit(1); }

  const members = await guild.members.fetch().catch((err) => {
    console.error('[fatal] could not fetch members:', err.message);
    process.exit(1);
  });
  console.log(`[staff-warning] cached ${members.size} members`);

  const mention = {};
  const missing = [];
  for (const [group, names] of Object.entries(GROUPS)) {
    for (const name of names) {
      const m = resolve(members, name);
      if (m) {
        mention[name] = `<@${m.id}>`;
        console.log(`[resolved] ${name} -> ${m.user.tag} (${m.id})`);
      } else {
        missing.push(`${group}: ${name}`);
        console.log(`[MISSING] ${name} (group: ${group})`);
      }
    }
  }

  if (missing.length) {
    console.log(`\n[staff-warning] ${missing.length} name(s) did not resolve:`);
    missing.forEach((m) => console.log(`  - ${m}`));
  }

  const line = (names) => names.map((n) => mention[n] || `@${n}`).join(' ');

  // "mention all" — one ping block, Trial + Staff + Girl Staff, no repeat
  // of the group breakdown (that's what blew the 2000-char cap last run).
  // Needs More Activity stays out of the mass-ping — one person, named on
  // its own line below, since that wasn't part of "mention all".
  const allPingNames = [...GROUPS.trial, ...GROUPS.staff, ...GROUPS.girl];
  const massPing = line(allPingNames);

  const body =
    `🚨 **Indian Hub Staff Activity Warning** ⚠️\n\n` +
    `${massPing}\n\n` +
    `👋 Hey everyone, this is an official reminder regarding your low activity and message counts in the general chat 💬. Being part of the staff team 🛡️ requires consistent engagement with the community 🤝.\n\n` +
    `⚡ **Needs More Activity:**\n${line(GROUPS.needsActivity)}\n\n` +
    `📢 Please make sure to step up your activity in the general chat moving forward, otherwise you will be removed from the staff team due to inactivity ❌. If you are currently busy with exams 📚 or personal issues 🏠, please inform the higher-ups 📩.\n` +
    `— Indian Hub Staff Team 🇮🇳✨`;

  console.log(`\n[staff-warning] body length: ${body.length}`);
  if (body.length > 2000) {
    console.error('[fatal] message exceeds 2000 chars — Discord will reject it. Aborting before send.');
    process.exit(1);
  }

  const channel = await client.channels.fetch(CHANNEL_ID).catch(() => null);
  if (!channel || !channel.isTextBased()) {
    console.error('[fatal] channel not found or not text-based');
    process.exit(1);
  }

  const resolvedIds = Object.values(mention).map((m) => m.slice(2, -1));

  await channel.send({ content: body, allowedMentions: { users: resolvedIds, parse: [] } });

  console.log(`[staff-warning] sent — ${resolvedIds.length} resolved, ${missing.length} missing.`);
  process.exit(0);
});

client.login(process.env.BOT_TOKEN).catch((e) => {
  console.error('[fatal]', e.message);
  process.exit(1);
});
