// moderation.js — Indian Hub moderation watchdog
// Attaches to an existing discord.js Client. Two independent features:
//
//   1. Missing-reason nag:
//      Watches chat for Greed Bot mod commands (.warn/.mute/.kick/.ban).
//      If a staff member runs one with no reason after the target, the bot
//      replies telling them to redo it with a proper reason. It does NOT
//      undo the action — Greed Bot owns that.
//
//   2. Mute/unmute strike system (audit-log based):
//      Every timeout (mute) or timeout-removal (unmute) a staff member
//      performs counts as one strike. Each strike warns them in the strike
//      channel (strike N/5). On the 5th strike the bot strips all staff-perk
//      roles, DMs them a removal notice with a "Get Support" button linking
//      to the ticket channel, and logs it.
//
// Strike counts persist to strikes.json so a restart doesn't reset progress.

const fs = require('node:fs');
const path = require('node:path');
const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  AuditLogEvent,
  PermissionFlagsBits,
  MessageFlags,
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
} = require('discord.js');

// ---------------------------------------------------------------------------
// Fixed config for the Indian Hub server.
// ---------------------------------------------------------------------------
const MOD_PREFIX     = '.';                       // Greed Bot prefix we watch
const MOD_COMMANDS   = ['warn', 'mute', 'kick', 'ban']; // commands that require a reason
const LOG_CHANNEL    = '1588059906471366687';     // all mod actions logged here
const STRIKE_CHANNEL = '1568877959769497741';     // public strike warnings
const TICKET_CHANNEL = '1546179841945108521';     // support ticket channel (button target)
const APPEAL_CHANNEL = '1588141521985601638';     // where a muted user can appeal the action
const STRIKE_LIMIT   = 5;                          // strikes before staff removal

// Roles stripped when a staff member hits the strike limit.
const STAFF_PERK_ROLES = [
  '1549851788167880814',
  '1547927431166435328',
  '1587502823376027718',
  '1587502471528587428',
  '1587502718816100565',
  '1547107867629461534',
  '1547108038257676288',
  '1585298235793080522',
  '1550031841946238976',
  '1318530707341049909',
  '1318530166758047816',
  '1563437618530623508',
  '1550204190775705682',
  '1318232018080759829',
  '1318232019305496667',
  '1566474645979537548',
  '1553669689861734430',
];

const HISTORY_FILE = path.join(__dirname, 'history.json');
const ADMIN_ID     = process.env.ADMIN_ID; // only this user may run ^history / edit / remove
const STAFF_GATE_ROLE = '1318530707341049909'; // only holders of this role are "staff" for strike purposes

// ---------------------------------------------------------------------------
// .vcmute — staff-only voice mute with a duration picker (10m / 30m / 1h).
// Pending unmutes are persisted so a restart doesn't leave anyone stuck muted;
// on boot we re-arm (or immediately clear) each one.
// ---------------------------------------------------------------------------
const VCMUTE_FILE = path.join(__dirname, 'vcmutes.json');
const VCMUTE_DURATIONS = {
  '10m': { label: '10 min', ms: 10 * 60 * 1000 },
  '30m': { label: '30 min', ms: 30 * 60 * 1000 },
  '1h':  { label: '1 hour', ms: 60 * 60 * 1000 },
};

function loadVcMutes() {
  try {
    const data = JSON.parse(fs.readFileSync(VCMUTE_FILE, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function saveVcMutes(list) {
  try {
    fs.writeFileSync(VCMUTE_FILE, JSON.stringify(list, null, 2));
  } catch (err) {
    console.error('[mod] failed to save vcmutes.json:', err.message);
  }
}

// Record a pending unmute (guildId + userId + absolute unmuteAt timestamp).
function addVcMute(guildId, userId, unmuteAt) {
  const list = loadVcMutes().filter((m) => !(m.guildId === guildId && m.userId === userId));
  list.push({ guildId, userId, unmuteAt });
  saveVcMutes(list);
}

function removeVcMute(guildId, userId) {
  const list = loadVcMutes().filter((m) => !(m.guildId === guildId && m.userId === userId));
  saveVcMutes(list);
}

// ---------------------------------------------------------------------------
// #1588059906471366687 log channel — Components v2 only, exactly four event
// kinds get posted here: Kicked, Striked (incl. 5/5 roles-stripped),
// Removed from staff, Banned. Nothing else reaches this channel.
// ---------------------------------------------------------------------------
const LOG_ACCENT = {
  kick:    0xff6600,
  strike:  0xffa500,
  stripped:0xff0000,
  removed: 0xff0000,
  ban:     0xff0000,
};

// Builds one Components v2 container: an accent-colored card with a title
// line, a separator, and a body of key/value lines. `fields` is an array of
// [label, value] pairs rendered as "**Label:** value".
function buildLogContainer(accentColor, titleLine, fields) {
  const container = new ContainerBuilder().setAccentColor(accentColor);
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(titleLine),
  );
  container.addSeparatorComponents(
    new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small),
  );
  const body = fields.map(([label, value]) => `**${label}:** ${value}`).join('\n');
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(body),
  );
  container.addTextDisplayComponents(
    new TextDisplayBuilder().setContent(`-# <t:${Math.floor(Date.now() / 1000)}:f>`),
  );
  return container;
}

// Sends a built container to the mod log channel as a Components v2 message.
async function sendModLog(client, container) {
  const logChannel = await client.channels.fetch(LOG_CHANNEL).catch(() => null);
  if (!logChannel) return;
  await logChannel
    .send({ components: [container], flags: MessageFlags.IsComponentsV2 })
    .catch((err) => console.error('[mod] log send failed:', err.message));
}

// ---------------------------------------------------------------------------
// Permanent history store.
//
//   userId -> {
//     current:       number,   // strikes in the ACTIVE cycle (0..STRIKE_LIMIT)
//     timesStripped: number,   // how many times they hit the limit & lost roles
//     nextId:        number,   // next case id to assign (monotonic, never reused)
//     nextBatchId:   number,   // next batch id to stamp on a strip event
//     cases: [
//       { id, type, reason, time, link, active, batchId }
//     ],
//   }
//
// "active" = still counting toward the current cycle. Removing a case sets
// active=false and drops `current` by one, but the case STAYS in the list,
// shown struck-through. History is never wiped — hitting the limit only
// resets `current` to 0 and bumps `timesStripped`.
//
// "batchId" = which role-strip event swept this case into Past History.
// null/undefined while a case is still live in the current cycle. Stamped
// once, at the moment of the strip, onto the 5 cases that caused it.
// ---------------------------------------------------------------------------
function loadHistory() {
  try {
    return JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function saveHistory(data) {
  try {
    fs.writeFileSync(HISTORY_FILE, JSON.stringify(data, null, 2));
  } catch (err) {
    console.error('[mod] failed to save history.json:', err.message);
  }
}

// Ensure a user record exists and return it (caller must saveHistory after).
function ensureRecord(data, userId) {
  if (!data[userId]) {
    data[userId] = { current: 0, timesStripped: 0, nextId: 1, nextBatchId: 1, cases: [] };
  }
  // Backfill fields if an older record is missing them.
  const r = data[userId];
  if (typeof r.current !== 'number') r.current = 0;
  if (typeof r.timesStripped !== 'number') r.timesStripped = 0;
  if (typeof r.nextId !== 'number') r.nextId = (r.cases?.length || 0) + 1;
  if (typeof r.nextBatchId !== 'number') r.nextBatchId = 1;
  if (!Array.isArray(r.cases)) r.cases = [];
  return r;
}

// ---------------------------------------------------------------------------
// groupPastCases — split every non-active (stripped) case into ordered
// batches for display, newest batch first, newest case first inside each.
//
// Cases already carrying a `batchId` (stamped at strip time, going forward)
// are grouped by that id directly. Older records predating this field have
// no `batchId` on their stripped cases — those get chunked into groups of
// STRIKE_LIMIT (5) in case order, oldest chunk = batch #1, matching how
// `timesStripped` would have counted them originally.
// Returns: [{ batchNum, cases: [...] }] newest batch first.
// ---------------------------------------------------------------------------
function groupPastCases(rec) {
  const stripped = rec.cases.filter((c) => !c.active);
  if (stripped.length === 0) return [];

  const hasBatchId = stripped.some((c) => typeof c.batchId === 'number');
  const batches = new Map(); // batchNum -> cases[]

  if (hasBatchId) {
    for (const c of stripped) {
      const b = typeof c.batchId === 'number' ? c.batchId : 0; // 0 = legacy/unstamped bucket
      if (!batches.has(b)) batches.set(b, []);
      batches.get(b).push(c);
    }
  } else {
    // Fallback: chunk oldest-first in groups of STRIKE_LIMIT.
    const ordered = [...stripped].sort((a, b) => a.id - b.id);
    for (let i = 0; i < ordered.length; i++) {
      const b = Math.floor(i / STRIKE_LIMIT) + 1;
      if (!batches.has(b)) batches.set(b, []);
      batches.get(b).push(ordered[i]);
    }
  }

  return [...batches.entries()]
    .sort((a, b) => b[0] - a[0]) // newest batch first
    .map(([batchNum, cases]) => ({
      batchNum,
      cases: [...cases].sort((a, b) => b.id - a.id), // newest case first
    }));
}

// ---------------------------------------------------------------------------
// Entry point — call attachModeration(client) once after the client is built.
// ---------------------------------------------------------------------------
function attachModeration(client) {

  // -------------------------------------------------------------------------
  // Shared strike engine.
  // Adds one strike to a staff member and handles the consequences:
  //   - below the limit: posts "Strike N/5" in the strike channel.
  //   - at the limit: strips staff-perk roles, DMs a removal notice with a
  //     support button, posts a public removal notice, logs it, resets count.
  //
  // type       — short machine-ish label stored on the case (e.g. "no-reason .warn").
  // reasonLine — short text shown in the strike warning explaining the cause.
  // extraLines — optional extra text shown under the reason line.
  // jumpLink   — optional Discord message jump URL; stored on the case and
  //              shown as a clickable link in the strike warning.
  // Returns the new current-cycle count, or null if exempt.
  // -------------------------------------------------------------------------
  async function applyStrike(guild, executorId, type, reasonLine, extraLines = '', jumpLink = '') {
    const executor = await guild.members.fetch(executorId).catch(() => null);
    if (!executor) return null;

    // Never strike the server owner or Administrators.
    if (executor.id === guild.ownerId) return null;
    if (executor.permissions.has(PermissionFlagsBits.Administrator)) return null;

    // Only holders of the staff gate role are "staff" for strike purposes.
    // Anyone without it — even if they trip a watched command or action —
    // walks clean. No strike, no case, no warning.
    if (!executor.roles.cache.has(STAFF_GATE_ROLE)) return null;

    // Append a permanent case and bump the active-cycle count.
    const data = loadHistory();
    const rec = ensureRecord(data, executorId);
    const caseId = rec.nextId++;
    rec.cases.push({
      id: caseId,
      type,
      reason: reasonLine,
      time: Date.now(),
      link: jumpLink || '',
      active: true,
    });
    rec.current += 1;
    const current = rec.current;
    saveHistory(data);

    const strikeChannel = await client.channels.fetch(STRIKE_CHANNEL).catch(() => null);

    if (current < STRIKE_LIMIT) {
      if (strikeChannel) {
        const warn = new EmbedBuilder()
          .setColor(0xffa500)
          .setTitle(`⚠️ Strike ${current}/${STRIKE_LIMIT}`)
          .setDescription(
            `<@${executorId}>, ${reasonLine}.\n\n` +
            (extraLines ? `${extraLines}\n\n` : '') +
            `**Strike ${current}/${STRIKE_LIMIT}.** If you reach ${STRIKE_LIMIT}/${STRIKE_LIMIT} ` +
            `you will be **removed from staff**.\n\n` +
            `Please follow proper procedure.` +
            (jumpLink ? `\n\n**Reason why you got strike** — [view message](${jumpLink})` : '')
          )
          .setTimestamp();

        // Appeal button on the strike message — the struck staff member can
        // open the appeal channel to contest this strike.
        const appealRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setLabel('Appeal this strike')
            .setStyle(ButtonStyle.Link)
            .setURL(`https://discord.com/channels/${guild.id}/${APPEAL_CHANNEL}`),
        );

        strikeChannel.send({ content: `<@${executorId}>`, embeds: [warn], components: [appealRow] }).catch(() => {});
      }

      await sendModLog(client, buildLogContainer(
        LOG_ACCENT.strike,
        '⚠️ **Striked**',
        [
          ['Staff', `<@${executorId}>`],
          ['Strike', `${current}/${STRIKE_LIMIT}`],
          ['Reason', reasonLine],
        ],
      ));

      return current;
    }

    // Limit reached — strip roles.
    const removable = STAFF_PERK_ROLES.filter((rid) => executor.roles.cache.has(rid));
    let rolesRemoved = [];
    if (removable.length > 0) {
      await executor.roles
        .remove(removable, 'Reached 5/5 strikes')
        .then(() => { rolesRemoved = removable; })
        .catch((err) => console.error('[mod] role removal failed:', err.message));
    }

    // DM the removed staff member with a support button.
    const dmEmbed = new EmbedBuilder()
      .setColor(0xff0000)
      .setTitle('You have been removed from staff')
      .setDescription(
        `You have exceeded the strike limit (**${STRIKE_LIMIT}/${STRIKE_LIMIT}**).\n\n` +
        `You are now removed from staff and your perks have been removed.\n\n` +
        `If you think the bot has made a mistake, make a ticket and get support.`
      )
      .setTimestamp();

    const ticketButton = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setLabel('Get Support')
        .setStyle(ButtonStyle.Link)
        .setURL(`https://discord.com/channels/${guild.id}/${TICKET_CHANNEL}`)
    );

    executor
      .send({ embeds: [dmEmbed], components: [ticketButton] })
      .catch(() => {
        if (strikeChannel) {
          strikeChannel
            .send(`<@${executorId}> has been removed from staff (DMs were closed, could not notify).`)
            .catch(() => {});
        }
      });

    if (strikeChannel) {
      const removed = new EmbedBuilder()
        .setColor(0xff0000)
        .setTitle('🚫 Staff Removed — 5/5 Strikes')
        .setDescription(
          `<@${executorId}> reached **${STRIKE_LIMIT}/${STRIKE_LIMIT}** strikes and has been ` +
          `**removed from staff**.`
        )
        .setTimestamp();
      strikeChannel.send({ embeds: [removed] }).catch(() => {});
    }

    await sendModLog(client, buildLogContainer(
      LOG_ACCENT.stripped,
      '🔒 **Roles Stripped — 5/5 Striked**',
      [
        ['Staff', `<@${executorId}>`],
        ['Strikes', `${STRIKE_LIMIT}/${STRIKE_LIMIT}`],
        ['Roles Removed', String(rolesRemoved.length)],
      ],
    ));

    await sendModLog(client, buildLogContainer(
      LOG_ACCENT.removed,
      '🚫 **User Removed From Staff**',
      [
        ['Staff', `<@${executorId}> (\`${executorId}\`)`],
        ['Reason', `Reached ${STRIKE_LIMIT}/${STRIKE_LIMIT} strikes`],
      ],
    ));

    // Hitting the limit closes out the cycle and keeps full history:
    // tag the 5 active cases that caused this strip with the next batchId
    // (so ^history can batch them under "Past History"), flip them to
    // active=false, bump timesStripped, bump nextBatchId, and zero current.
    // Cases remain forever, just moved out of the active cycle.
    {
      const d2 = loadHistory();
      const r2 = ensureRecord(d2, executorId);
      const batchId = r2.nextBatchId++;
      const activeCases = r2.cases.filter((c) => c.active);
      for (const c of activeCases.slice(-STRIKE_LIMIT)) {
        c.active = false;
        c.batchId = batchId;
      }
      r2.timesStripped += 1;
      r2.current = 0;
      saveHistory(d2);
    }

    return current;
  }

  // -------------------------------------------------------------------------
  // Feature 1 — nag + strike on a mod command typed with no reason.
  // -------------------------------------------------------------------------
  client.on('messageCreate', async (message) => {
    if (!message.guild) return;
    if (message.author.bot) return;
    if (!message.content.startsWith(MOD_PREFIX)) return;

    // Parse "." + command + rest.
    const withoutPrefix = message.content.slice(MOD_PREFIX.length);
    const parts = withoutPrefix.trim().split(/\s+/);
    const command = parts[0]?.toLowerCase();
    if (!MOD_COMMANDS.includes(command)) return;

    // parts: [command, target, ...reasonWords]
    // target is a mention or an ID. Reason is everything after it.
    const target = parts[1];
    if (!target) return; // ".warn" alone — Greed Bot will reject it, nothing to nag.

    const reasonWords = parts.slice(2);
    const reason = reasonWords.join(' ').trim();

    if (reason.length === 0) {
      // No reason given — do NOT reply in the command channel. Only strike
      // (posted in the strike channel) and log. The strike message carries a
      // jump link back to this exact command message.
      const current = await applyStrike(
        message.guild,
        message.author.id,
        `no-reason .${command}`,
        `you ran \`.${command}\` with **no reason**`,
        'Always include a specific reason for every moderation action.',
        message.url
      );
      if (current === null) return; // not staff (no gate role) or exempt — no strike, no log.
      // applyStrike already posted the "Striked" (or stripped+removed) log
      // entries above — the no-reason command itself never gets a separate
      // log line in #1588059906471366687.
    }
  });

  // -------------------------------------------------------------------------
  // Feature 2 — strike system via audit log. NO REVERSAL.
  // guildAuditLogEntryCreate fires for every audit-logged member update.
  // We catch three things a staff member can do:
  //   - timeout (chat mute)
  //   - voice server-mute
  //   - voice server-deafen
  // The action STAYS in place — the target remains muted/deafened/timed out.
  // The executor gets one strike. The muted target is DM'd an appeal notice
  // with a button linking to the appeal channel, so they can contest it.
  // -------------------------------------------------------------------------
  client.on('guildAuditLogEntryCreate', async (entry, guild) => {
    if (entry.action !== AuditLogEvent.MemberUpdate) return;

    const executorId = entry.executorId;
    if (!executorId) return;

    // Ignore anything the bot itself did.
    if (executorId === client.user.id) return;

    // Detect which moderation action this update represents.
    const timeoutChange = entry.changes?.find((c) => c.key === 'communication_disabled_until');
    const muteChange    = entry.changes?.find((c) => c.key === 'mute');   // voice server-mute
    const deafenChange  = entry.changes?.find((c) => c.key === 'deaf');   // voice server-deafen

    // Only act when an action was TURNED ON (mute/deafen/timeout applied).
    const didTimeout = timeoutChange && Boolean(timeoutChange.new);
    const didMute    = muteChange    && muteChange.new === true;
    const didDeafen  = deafenChange  && deafenChange.new === true;

    if (!didTimeout && !didMute && !didDeafen) return;

    const targetId = entry.targetId;

    // Resolve executor (for the strike check).
    const executor = await guild.members.fetch(executorId).catch(() => null);
    if (!executor) return;

    // Never strike the server owner or Administrators.
    if (executor.id === guild.ownerId) return;
    if (executor.permissions.has(PermissionFlagsBits.Administrator)) return;

    const actionWord = didDeafen ? 'deafen' : (didMute ? 'voice-mute' : 'mute');

    // Add the strike. The action itself is left untouched — the target stays
    // muted/deafened/timed out. The struck staff member gets an Appeal button
    // on their strike message in the strike channel (handled in applyStrike).
    const current = await applyStrike(
      guild,
      executorId,
      `unauthorized ${actionWord}`,
      'do not **mute or deafen** others',
      ''
    );
    if (current === null) return; // exempt (owner/admin / not staff) or executor left.
    // applyStrike already posted the "Striked" log + strike message above —
    // this listener adds no extra line and does not DM the target.
  });

  // -------------------------------------------------------------------------
  // Feature 3 — log kicks and bans, from the audit log. These are the only
  // two action types from this listener allowed into #1588059906471366687.
  // -------------------------------------------------------------------------
  client.on('guildAuditLogEntryCreate', async (entry, guild) => {
    let titleLine, accent;
    if (entry.action === AuditLogEvent.MemberKick) {
      titleLine = '👢 **Member Kicked**';
      accent = LOG_ACCENT.kick;
    } else if (entry.action === AuditLogEvent.MemberBanAdd) {
      titleLine = '🔨 **Member Banned**';
      accent = LOG_ACCENT.ban;
    } else {
      return;
    }

    await sendModLog(client, buildLogContainer(
      accent,
      titleLine,
      [
        ['Target', entry.targetId ? `<@${entry.targetId}> (\`${entry.targetId}\`)` : 'Unknown'],
        ['By', entry.executorId ? `<@${entry.executorId}>` : 'Unknown'],
        ['Reason', entry.reason || '*none given*'],
      ],
    ));
  });

  // -------------------------------------------------------------------------
  // Feature 4 — ^history <@user|id>  (admin only)
  // Shows a staff member's permanent strike history with Edit / Remove
  // buttons. Current-cycle count resets after each 5/5, but every case and
  // the times-stripped count persist forever.
  // -------------------------------------------------------------------------

  // Discord hard limit on embed description. Leave headroom for the
  // "truncated" marker itself so we never kiss the ceiling exactly.
  const DESC_LIMIT = 4096;
  const TRUNCATE_MARK = '\n\n*…history truncated, too many cases to show.*';

  // Render one case line-pair (header + details), struck through separately
  // per-line when the case is no longer active, so markdown never bridges
  // the newline between them.
  function renderCase(c) {
    const when = `<t:${Math.floor(c.time / 1000)}:R>`;
    const linkText = c.link ? ` · [jump](${c.link})` : '';
    const headerText = `**Case #${c.id} — ${c.type}**`;
    const detailsText = `${c.reason} · ${when}${linkText}`;

    if (c.active) {
      return `${headerText}\n${detailsText}`;
    }
    return `~~${headerText}~~\n~~${detailsText}~~`;
  }

  // Build the history embed + button row for a target user.
  function buildHistoryView(targetId, rec, displayName) {
    const activeCases = rec.cases.filter((c) => c.active);
    const total = rec.cases.length;

    const summary =
      `**${total}** case${total === 1 ? '' : 's'} on record — ` +
      `**${rec.current}/${STRIKE_LIMIT}** this cycle — ` +
      `roles stripped **${rec.timesStripped}** time${rec.timesStripped === 1 ? '' : 's'}.`;

    const sections = [summary];

    // --- Current Cycle -----------------------------------------------------
    sections.push(`__**Current Cycle (${rec.current}/${STRIKE_LIMIT})**__`);
    if (rec.current === 0) {
      sections.push('*No active cases in this cycle.*');
    } else {
      const shown = [...activeCases].sort((a, b) => b.id - a.id).map(renderCase);
      sections.push(shown.join('\n\n'));
    }

    // --- Past History, batched by strip event -------------------------------
    const batches = groupPastCases(rec);
    for (const batch of batches) {
      sections.push(`__**Past History — Batch #${batch.batchNum} (Roles Stripped)**__`);
      sections.push(batch.cases.map(renderCase).join('\n\n'));
    }

    // Assemble, truncating safely before Discord's 4096-char description cap.
    // Add section-by-section so a batch that would overflow gets dropped
    // whole, with a clean marker, instead of being cut mid-markdown.
    let description = '';
    for (const chunk of sections) {
      const candidate = description ? `${description}\n\n${chunk}` : chunk;
      if (candidate.length > DESC_LIMIT - TRUNCATE_MARK.length) {
        description += TRUNCATE_MARK;
        break;
      }
      description = candidate;
    }

    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle(`History for ${displayName}`)
      .setDescription(description || summary);

    if (total === 0) {
      embed.addFields({ name: 'Clean', value: 'No cases on record.', inline: false });
    }

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`hist_edit_${targetId}`)
        .setLabel('Edit a reason')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(total === 0),
      new ButtonBuilder()
        .setCustomId(`hist_remove_${targetId}`)
        .setLabel('Remove a case')
        .setStyle(ButtonStyle.Danger)
        .setDisabled(activeCases.length === 0),
    );

    return { embed, row };
  }

  client.on('messageCreate', async (message) => {
    if (!message.guild) return;
    if (message.author.bot) return;

    const HIST_PREFIX = process.env.PREFIX || '^';
    if (!message.content.startsWith(`${HIST_PREFIX}history`)) return;

    // Admin only.
    if (message.author.id !== ADMIN_ID) {
      return message.reply('Only the admin can view strike history.').catch(() => {});
    }

    // Resolve the target: a mention or a raw ID.
    const mention = message.mentions.users.first();
    const rawId = message.content.trim().split(/\s+/)[1];
    const targetId = mention ? mention.id : (rawId && /^\d{15,25}$/.test(rawId) ? rawId : null);

    if (!targetId) {
      return message.reply(`Usage: \`${HIST_PREFIX}history @user\` or \`${HIST_PREFIX}history <userID>\``).catch(() => {});
    }

    const data = loadHistory();
    const rec = ensureRecord(data, targetId);
    saveHistory(data); // persist any backfilled fields

    const user = await client.users.fetch(targetId).catch(() => null);
    const displayName = user ? user.tag : targetId;

    const { embed, row } = buildHistoryView(targetId, rec, displayName);
    message.reply({ embeds: [embed], components: [row] }).catch(() => {});
  });

  // -------------------------------------------------------------------------
  // Interaction handler for the history buttons / select menus / modals.
  // All gated to ADMIN_ID.
  // -------------------------------------------------------------------------
  client.on('interactionCreate', async (interaction) => {
    const id = interaction.customId || '';
    if (!id.startsWith('hist_')) return;

    if (interaction.user.id !== ADMIN_ID) {
      return interaction.reply({ content: 'Admin only.', flags: MessageFlags.Ephemeral }).catch(() => {});
    }

    // ---- Button: "Edit a reason" -> show select of active+removed cases ----
    if (interaction.isButton() && id.startsWith('hist_edit_')) {
      const targetId = id.slice('hist_edit_'.length);
      const rec = ensureRecord(loadHistory(), targetId);
      const options = rec.cases
        .slice(-25)
        .reverse()
        .map((c) => ({
          label: `Case #${c.id} — ${c.type}`.slice(0, 100),
          description: (c.reason || '').slice(0, 100),
          value: String(c.id),
        }));
      if (options.length === 0) {
        return interaction.reply({ content: 'No cases to edit.', flags: MessageFlags.Ephemeral }).catch(() => {});
      }
      const menu = new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`hist_editpick_${targetId}`)
          .setPlaceholder('Pick a case to edit its reason')
          .addOptions(options),
      );
      return interaction.reply({ components: [menu], flags: MessageFlags.Ephemeral }).catch(() => {});
    }

    // ---- Button: "Remove a case" -> show select of ACTIVE cases ------------
    if (interaction.isButton() && id.startsWith('hist_remove_')) {
      const targetId = id.slice('hist_remove_'.length);
      const rec = ensureRecord(loadHistory(), targetId);
      const options = rec.cases
        .filter((c) => c.active)
        .slice(-25)
        .reverse()
        .map((c) => ({
          label: `Case #${c.id} — ${c.type}`.slice(0, 100),
          description: (c.reason || '').slice(0, 100),
          value: String(c.id),
        }));
      if (options.length === 0) {
        return interaction.reply({ content: 'No active cases to remove.', flags: MessageFlags.Ephemeral }).catch(() => {});
      }
      const menu = new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`hist_removepick_${targetId}`)
          .setPlaceholder('Pick a case to remove')
          .addOptions(options),
      );
      return interaction.reply({ components: [menu], flags: MessageFlags.Ephemeral }).catch(() => {});
    }

    // ---- Select: picked a case to edit -> open modal for new reason --------
    if (interaction.isStringSelectMenu() && id.startsWith('hist_editpick_')) {
      const targetId = id.slice('hist_editpick_'.length);
      const caseId = interaction.values[0];
      const modal = new ModalBuilder()
        .setCustomId(`hist_editmodal_${targetId}_${caseId}`)
        .setTitle(`Edit reason — Case #${caseId}`)
        .addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId('newreason')
              .setLabel('New reason')
              .setStyle(TextInputStyle.Paragraph)
              .setRequired(true)
              .setMaxLength(500),
          ),
        );
      return interaction.showModal(modal).catch(() => {});
    }

    // ---- Select: picked a case to remove -> soft-delete it -----------------
    if (interaction.isStringSelectMenu() && id.startsWith('hist_removepick_')) {
      const targetId = id.slice('hist_removepick_'.length);
      const caseId = Number(interaction.values[0]);
      const data = loadHistory();
      const rec = ensureRecord(data, targetId);
      const c = rec.cases.find((x) => x.id === caseId);
      if (!c) {
        return interaction.reply({ content: 'Case not found.', flags: MessageFlags.Ephemeral }).catch(() => {});
      }
      if (c.active) {
        c.active = false;
        if (rec.current > 0) rec.current -= 1; // pardon drops the active-cycle count
      }
      saveHistory(data);
      return interaction
        .reply({ content: `Case #${caseId} removed. Cycle now ${rec.current}/${STRIKE_LIMIT}.`, flags: MessageFlags.Ephemeral })
        .catch(() => {});
    }

    // ---- Modal submit: write the edited reason -----------------------------
    if (interaction.isModalSubmit() && id.startsWith('hist_editmodal_')) {
      const rest = id.slice('hist_editmodal_'.length);
      const underscore = rest.lastIndexOf('_');
      const targetId = rest.slice(0, underscore);
      const caseId = Number(rest.slice(underscore + 1));
      const newReason = interaction.fields.getTextInputValue('newreason').trim();

      const data = loadHistory();
      const rec = ensureRecord(data, targetId);
      const c = rec.cases.find((x) => x.id === caseId);
      if (!c) {
        return interaction.reply({ content: 'Case not found.', flags: MessageFlags.Ephemeral }).catch(() => {});
      }
      c.reason = newReason;
      saveHistory(data);
      return interaction
        .reply({ content: `Case #${caseId} reason updated.`, flags: MessageFlags.Ephemeral })
        .catch(() => {});
    }
  });

  // -------------------------------------------------------------------------
  // Feature 5 — .vcmute @user <reason>  (staff-gate role only)
  // Voice server-mutes the target, then asks the staff member to pick a
  // duration (10m / 30m / 1h) via buttons. On pick, the mute is timed and the
  // bot auto-unmutes when it elapses. Pending unmutes persist to vcmutes.json
  // so a restart re-arms them instead of leaving someone muted forever.
  //
  // Because the BOT performs the mute, the audit-log strike watcher (which
  // skips the bot's own actions) never strikes the staff member for it.
  // -------------------------------------------------------------------------

  // Who may run .vcmute: staff-gate role holders OR Administrators.
  function canUseVcMute(member) {
    if (!member) return false;
    if (member.permissions?.has(PermissionFlagsBits.Administrator)) return true;
    return Boolean(member.roles?.cache?.has(STAFF_GATE_ROLE));
  }

  // Role-hierarchy guard. Returns an error string if the actor may NOT mute the
  // target, or null if the mute is allowed.
  //   - never the server owner
  //   - never yourself
  //   - never a target whose highest role is >= yours (equal or above)
  // Admins are bound by the same rules (owner + equal/above still protected),
  // which keeps one admin from muting another of equal standing.
  function vcMuteHierarchyError(actor, target) {
    if (actor.id === target.id) return 'You cannot voice-mute yourself.';
    if (target.id === target.guild.ownerId) return 'You cannot voice-mute the server owner.';
    if (target.permissions?.has(PermissionFlagsBits.Administrator) &&
        !actor.permissions?.has(PermissionFlagsBits.Administrator)) {
      return 'You cannot voice-mute an administrator.';
    }
    // Owner can mute anyone below them.
    if (actor.id === actor.guild.ownerId) return null;
    if (target.roles.highest.position >= actor.roles.highest.position) {
      return 'You cannot voice-mute someone with a role equal to or higher than yours.';
    }
    return null;
  }

  // In-memory timers keyed by `${guildId}:${userId}` so we can cancel/replace.
  const vcTimers = new Map();

  async function performVcUnmute(guildId, userId) {
    const key = `${guildId}:${userId}`;
    const t = vcTimers.get(key);
    if (t) { clearTimeout(t); vcTimers.delete(key); }
    removeVcMute(guildId, userId);

    const guild = await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) return;
    const member = await guild.members.fetch(userId).catch(() => null);
    if (!member) return;
    // Only touch it if they're actually still server-muted.
    if (member.voice?.serverMute) {
      await member.voice.setMute(false, 'vcmute duration elapsed').catch(() => {});
    }
  }

  // Arm a timer for a pending unmute. If it's already past due, unmute now.
  function scheduleVcUnmute(guildId, userId, unmuteAt) {
    const key = `${guildId}:${userId}`;
    const existing = vcTimers.get(key);
    if (existing) clearTimeout(existing);

    const delay = unmuteAt - Date.now();
    if (delay <= 0) {
      performVcUnmute(guildId, userId).catch(() => {});
      return;
    }
    // setTimeout caps at ~24.8 days; our max is 1h, so a direct delay is fine.
    const timer = setTimeout(() => {
      performVcUnmute(guildId, userId).catch((err) => console.error('[mod] vc auto-unmute failed:', err.message));
    }, delay);
    timer.unref?.();
    vcTimers.set(key, timer);
  }

  // Re-arm any pending unmutes left over from before a restart.
  for (const m of loadVcMutes()) {
    if (m && m.guildId && m.userId && typeof m.unmuteAt === 'number') {
      scheduleVcUnmute(m.guildId, m.userId, m.unmuteAt);
    }
  }

  // .vcunmute @user  — staff/admin, lifts a voice mute early and cancels the
  // pending auto-unmute timer. Same access + hierarchy rules as .vcmute.
  client.on('messageCreate', async (message) => {
    if (!message.guild) return;
    if (message.author.bot) return;
    if (!message.content.startsWith(MOD_PREFIX)) return;

    const parts = message.content.slice(MOD_PREFIX.length).trim().split(/\s+/);
    if (parts[0]?.toLowerCase() !== 'vcunmute') return;

    const author = await message.guild.members.fetch(message.author.id).catch(() => null);
    if (!canUseVcMute(author)) {
      return message.reply('Only staff or admins can use `.vcunmute`.').catch(() => {});
    }

    const mention = message.mentions.members?.first();
    const rawId = parts[1];
    const targetId = mention ? mention.id : (rawId && /^\d{15,25}$/.test(rawId) ? rawId : null);
    if (!targetId) {
      return message.reply('Usage: `.vcunmute @user`').catch(() => {});
    }

    const target = await message.guild.members.fetch(targetId).catch(() => null);
    if (!target) {
      return message.reply('That member is not in the server.').catch(() => {});
    }

    const hierErr = vcMuteHierarchyError(author, target);
    if (hierErr) {
      return message.reply(hierErr).catch(() => {});
    }

    const wasMuted = Boolean(target.voice?.serverMute);
    // performVcUnmute cancels the timer, clears the persisted entry, and
    // unmutes if they're still server-muted.
    await performVcUnmute(message.guild.id, targetId);

    await sendModLog(client, buildLogContainer(
      LOG_ACCENT.strike,
      '🔊 **Voice Unmuted**',
      [
        ['Member', `<@${targetId}>`],
        ['By', `<@${message.author.id}>`],
      ],
    ));

    message.reply(
      wasMuted
        ? `<@${targetId}> has been voice-unmuted.`
        : `<@${targetId}> wasn't voice-muted, but any pending timer was cleared.`
    ).catch(() => {});
  });

  client.on('messageCreate', async (message) => {
    if (!message.guild) return;
    if (message.author.bot) return;
    if (!message.content.startsWith(MOD_PREFIX)) return;

    const parts = message.content.slice(MOD_PREFIX.length).trim().split(/\s+/);
    if (parts[0]?.toLowerCase() !== 'vcmute') return;

    // Staff-gate role OR Administrator only.
    const author = await message.guild.members.fetch(message.author.id).catch(() => null);
    if (!canUseVcMute(author)) {
      return message.reply('Only staff or admins can use `.vcmute`.').catch(() => {});
    }

    // Resolve target: mention or raw ID as the first argument.
    const mention = message.mentions.members?.first();
    const rawId = parts[1];
    const targetId = mention ? mention.id : (rawId && /^\d{15,25}$/.test(rawId) ? rawId : null);
    if (!targetId) {
      return message.reply('Usage: `.vcmute @user <reason>`').catch(() => {});
    }

    const target = await message.guild.members.fetch(targetId).catch(() => null);
    if (!target) {
      return message.reply('That member is not in the server.').catch(() => {});
    }
    if (target.user.bot) {
      return message.reply('You cannot voice-mute a bot.').catch(() => {});
    }

    // Role hierarchy: no owner, no self, no equal/higher roles.
    const hierErr = vcMuteHierarchyError(author, target);
    if (hierErr) {
      return message.reply(hierErr).catch(() => {});
    }

    if (!target.voice?.channel) {
      return message.reply('That member is not connected to a voice channel.').catch(() => {});
    }

    // Reason is everything after the target. Required.
    const reasonStart = mention ? 2 : 2; // parts[0]=vcmute, parts[1]=target
    const reason = parts.slice(reasonStart).join(' ').trim();
    if (!reason) {
      return message.reply('A reason is required: `.vcmute @user <reason>`').catch(() => {});
    }

    // Apply the mute immediately; duration is chosen next.
    try {
      await target.voice.setMute(true, `vcmute by ${message.author.tag}: ${reason}`);
    } catch (err) {
      return message.reply(`Could not voice-mute them: ${err.message}`).catch(() => {});
    }

    // Duration buttons. customId carries target + reason (reason base64 so the
    // delimiter is safe). Format: vcmute:<dur>:<targetId>:<reasonB64>
    const reasonB64 = Buffer.from(reason, 'utf8').toString('base64');
    const row = new ActionRowBuilder().addComponents(
      ...Object.entries(VCMUTE_DURATIONS).map(([k, d]) =>
        new ButtonBuilder()
          .setCustomId(`vcmute:${k}:${targetId}:${reasonB64}`)
          .setLabel(d.label)
          .setStyle(ButtonStyle.Secondary),
      ),
    );

    const embed = new EmbedBuilder()
      .setColor(0xffa500)
      .setTitle('🔇 Voice mute — choose a duration')
      .setDescription(
        `<@${targetId}> is now voice-muted.\n\n` +
        `**Reason:** ${reason}\n\n` +
        `Pick how long the mute should last:`
      )
      .setTimestamp();

    message.reply({ embeds: [embed], components: [row] }).catch(() => {});
  });

  // Duration-button handler for .vcmute.
  client.on('interactionCreate', async (interaction) => {
    if (!interaction.isButton()) return;
    const id = interaction.customId || '';
    if (!id.startsWith('vcmute:')) return;

    const guild = interaction.guild;

    // Only staff or admins may pick the duration.
    const actor = await guild.members.fetch(interaction.user.id).catch(() => null);
    if (!canUseVcMute(actor)) {
      return interaction.reply({ content: 'Only staff or admins can set the duration.', flags: MessageFlags.Ephemeral }).catch(() => {});
    }

    const [, dur, targetId, reasonB64] = id.split(':');
    const spec = VCMUTE_DURATIONS[dur];
    if (!spec) {
      return interaction.reply({ content: 'Unknown duration.', flags: MessageFlags.Ephemeral }).catch(() => {});
    }
    let reason = '';
    try { reason = Buffer.from(reasonB64 || '', 'base64').toString('utf8'); } catch { reason = ''; }

    const target = await guild.members.fetch(targetId).catch(() => null);
    if (!target) {
      return interaction.reply({ content: 'That member left the server.', flags: MessageFlags.Ephemeral }).catch(() => {});
    }

    // Same hierarchy guard as the command.
    const hierErr = vcMuteHierarchyError(actor, target);
    if (hierErr) {
      return interaction.reply({ content: hierErr, flags: MessageFlags.Ephemeral }).catch(() => {});
    }

    // Make sure they're muted (they may have been unmuted between steps).
    if (!target.voice?.serverMute) {
      await target.voice?.setMute(true, `vcmute by ${interaction.user.tag}: ${reason}`).catch(() => {});
    }

    const unmuteAt = Date.now() + spec.ms;
    addVcMute(guild.id, targetId, unmuteAt);
    scheduleVcUnmute(guild.id, targetId, unmuteAt);

    // Log the vcmute action to the mod log (Components v2 card).
    await sendModLog(client, buildLogContainer(
      LOG_ACCENT.strike,
      '🔇 **Voice Muted**',
      [
        ['Member', `<@${targetId}>`],
        ['By', `<@${interaction.user.id}>`],
        ['Duration', spec.label],
        ['Reason', reason || '*none*'],
        ['Unmutes', `<t:${Math.floor(unmuteAt / 1000)}:R>`],
      ],
    ));

    const done = new EmbedBuilder()
      .setColor(0x3ba55d)
      .setTitle('🔇 Voice mute set')
      .setDescription(
        `<@${targetId}> is voice-muted for **${spec.label}**.\n\n` +
        `**Reason:** ${reason}\n` +
        `Auto-unmutes <t:${Math.floor(unmuteAt / 1000)}:R>.`
      )
      .setTimestamp();

    // Replace the duration prompt with the confirmation; drops the buttons.
    interaction.update({ embeds: [done], components: [] }).catch(() => {});
  });

  console.log('[mod] moderation watchdog attached.');
}

module.exports = { attachModeration, loadHistory, saveHistory, ensureRecord };
