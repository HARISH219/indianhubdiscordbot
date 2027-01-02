// tagstrike.js — Server Tag punishment watchdog
//
// Watches every staff member (holder of STAFF_GATE_ROLE below) for the
// moment Discord reports them dropping out of this server's Server Tag
// (primary_guild.identityEnabled flips false, or identityGuildId changes
// away from this guild). That edge — wearing -> not wearing — starts a 6h
// punishment clock:
//
//   1. Post a notice in the strike channel: put the tag back or take a
//      strike in 6 hours. Pings the member.
//   2. Persist the deadline to disk (data/tagstrike.json) so a restart
//      doesn't lose it — re-armed on boot via the 'clientReady' handler.
//   3. At the deadline, re-check the member live:
//        - wearing again  -> clear the clock, post a "restored in time" line.
//        - still missing  -> post a strike notice and bump a standalone
//          counter. That's it — message + count only.
//
// Message-only, on purpose: this never touches roles. No role is added,
// removed, or stripped anywhere in this file, no matter how many tag
// strikes a member racks up. It does not call into moderation.js's
// applyStrike either, so a tag violation can never cascade into the 5/5
// staff-removal role strip that system runs for mutes/no-reason commands.
// If role consequences are ever wanted here, that's a separate ticket.
//
// Putting the tag back before the deadline at any point cancels the clock
// immediately (does not wait for the timer to fire).
//
// Detection reuses tagrole/tag.js's isWearingServerTag — the same check the
// live /tagrole role sync uses — so this never guesses at bio text.

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { EmbedBuilder } = require('discord.js');
const { isWearingServerTag } = require('./tagrole/tag');

// Same public strike/warning channel moderation.js posts strikes into —
// keeps every punishment notice, tag or otherwise, in one place.
const STRIKE_CHANNEL  = '1568877959769497741';
// Same staff gate moderation.js uses to decide who counts as "staff" for
// strike purposes. Duplicated here (not imported) so this file has no
// dependency on moderation.js and cannot reach into its role-strip logic.
const STAFF_GATE_ROLE = '1318530707341049909';
const DEADLINE_MS     = 6 * 60 * 60 * 1000; // 6 hours to put the tag back
const STATE_FILE      = path.join(__dirname, 'data', 'tagstrike.json');

// ---------------------------------------------------------------------------
// Pending-deadline store — one entry per (guildId, userId) currently on the
// clock, plus a running strike count per user. Flat JSON object, rewritten
// whole (same pattern as moderation.js's vcmutes.json).
//   { pending: [{ guildId, userId, deadlineAt }], strikes: { userId: count } }
// ---------------------------------------------------------------------------
function loadState() {
  try {
    const data = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    return {
      pending: Array.isArray(data.pending) ? data.pending : [],
      strikes: data.strikes && typeof data.strikes === 'object' ? data.strikes : {},
    };
  } catch {
    return { pending: [], strikes: {} };
  }
}

function saveState(state) {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  } catch (err) {
    console.error('[tagstrike] failed to save tagstrike.json:', err.message);
  }
}

function getPending(guildId, userId) {
  return loadState().pending.find((p) => p.guildId === guildId && p.userId === userId) ?? null;
}

function upsertPending(entry) {
  const state = loadState();
  state.pending = state.pending.filter((p) => !(p.guildId === entry.guildId && p.userId === entry.userId));
  state.pending.push(entry);
  saveState(state);
}

function removePending(guildId, userId) {
  const state = loadState();
  state.pending = state.pending.filter((p) => !(p.guildId === guildId && p.userId === userId));
  saveState(state);
}

// Bumps and returns the running tag-strike count for a user. Purely a
// counter for the notice text — never read by anything that touches roles.
function bumpStrikeCount(userId) {
  const state = loadState();
  state.strikes[userId] = (state.strikes[userId] || 0) + 1;
  saveState(state);
  return state.strikes[userId];
}

// ---------------------------------------------------------------------------
// Entry point — call attachTagStrike(client) once, anywhere after the client
// is built. Self-contained: no other module's return value required.
// ---------------------------------------------------------------------------
function attachTagStrike(client) {
  // Live re-arm timers, keyed "guildId:userId". Rebuilt on every boot from
  // tagstrike.json — never relied on alone, disk is the source of truth.
  const timers = new Map();
  // Last-seen wearing state per staff member, keyed "guildId:userId". Only
  // used to detect the true/false -> false/true edges; never persisted —
  // reseeded from the first event seen after each boot, no-op by design.
  const lastState = new Map();

  const key = (guildId, userId) => `${guildId}:${userId}`;

  async function getStrikeChannel() {
    return client.channels.fetch(STRIKE_CHANNEL).catch(() => null);
  }

  async function sendPunishmentNotice(member, deadlineAt) {
    const channel = await getStrikeChannel();
    if (!channel) {
      console.error('[tagstrike] strike channel not reachable, notice not sent.');
      return;
    }
    const embed = new EmbedBuilder()
      .setColor(0xff0000)
      .setTitle('🏷️ Server Tag Removed — Staff Notice')
      .setDescription(
        `<@${member.id}>, you have **removed the server tag**.\n\n` +
        `Put it back or else **your role will get a strike in 6 hours**.\n\n` +
        `Deadline: <t:${Math.floor(deadlineAt / 1000)}:R> (<t:${Math.floor(deadlineAt / 1000)}:f>)`
      )
      .setTimestamp();
    await channel
      .send({ content: `<@${member.id}>`, embeds: [embed], allowedMentions: { users: [member.id] } })
      .catch((err) => console.error('[tagstrike] notice send failed:', err.message));
  }

  async function sendRestoredNotice(member) {
    const channel = await getStrikeChannel();
    if (!channel) return;
    await channel
      .send(`✅ <@${member.id}> put the server tag back before the deadline — no strike.`)
      .catch(() => {});
  }

  // Message-only strike — no role is touched here, ever.
  async function sendStrikeNotice(member) {
    const channel = await getStrikeChannel();
    if (!channel) return;
    const count = bumpStrikeCount(member.id);
    const embed = new EmbedBuilder()
      .setColor(0xffa500)
      .setTitle('⚠️ Server Tag Strike')
      .setDescription(
        `<@${member.id}> did not restore the server tag within the 6 hour deadline.\n\n` +
        `**Tag strikes: ${count}.**`
      )
      .setTimestamp();
    await channel
      .send({ content: `<@${member.id}>`, embeds: [embed], allowedMentions: { users: [member.id] } })
      .catch((err) => console.error('[tagstrike] strike notice send failed:', err.message));
  }

  // Deadline hit — re-check live state and either clear or strike.
  async function resolveDeadline(guildId, userId) {
    timers.delete(key(guildId, userId));

    const guild = await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) {
      removePending(guildId, userId);
      return;
    }
    const member = await guild.members.fetch(userId).catch(() => null);
    if (!member) {
      // Left the server — nothing to strike, nothing to track.
      removePending(guildId, userId);
      return;
    }

    const wearing = isWearingServerTag(member.user, guildId);
    lastState.set(key(guildId, userId), wearing);
    removePending(guildId, userId);

    if (wearing) {
      await sendRestoredNotice(member);
      return;
    }

    await sendStrikeNotice(member);
  }

  function arm(guildId, userId, deadlineAt) {
    const k = key(guildId, userId);
    const existing = timers.get(k);
    if (existing) clearTimeout(existing);

    const delay = Math.max(0, deadlineAt - Date.now());
    const timer = setTimeout(() => {
      resolveDeadline(guildId, userId).catch((err) =>
        console.error('[tagstrike] deadline resolve failed:', err.message)
      );
    }, delay);
    timer.unref?.();
    timers.set(k, timer);
  }

  // Core transition check — call on every event that might move a staff
  // member's tag state. No-ops for non-staff, bots, and unchanged state.
  async function handleTransition(member) {
    if (!member?.user || member.user.bot) return;
    const guild = member.guild;
    if (!guild) return;
    if (!member.roles.cache.has(STAFF_GATE_ROLE)) return;

    const wearing = isWearingServerTag(member.user, guild.id);
    const k = key(guild.id, member.id);
    // First sighting after a boot seeds state without firing — avoids a
    // false "removed" strike clock on reconnect/cache-fill.
    const was = lastState.has(k) ? lastState.get(k) : wearing;
    lastState.set(k, wearing);

    if (was && !wearing) {
      // Tag just came off. One live clock at a time — a flicker while a
      // clock is already running does not reset or extend it.
      if (getPending(guild.id, member.id)) return;
      const deadlineAt = Date.now() + DEADLINE_MS;
      upsertPending({ guildId: guild.id, userId: member.id, deadlineAt });
      arm(guild.id, member.id, deadlineAt);
      await sendPunishmentNotice(member, deadlineAt);
      return;
    }

    if (!was && wearing) {
      // Tag came back — cancel the clock immediately if one was running.
      const pending = getPending(guild.id, member.id);
      if (!pending) return;
      const existing = timers.get(k);
      if (existing) clearTimeout(existing);
      timers.delete(k);
      removePending(guild.id, member.id);
      await sendRestoredNotice(member);
    }
  }

  // primary_guild (Server Tag) changes arrive as userUpdate on the raw User,
  // same as tagrole/index.js relies on — this is the primary signal.
  client.on('userUpdate', async (_oldUser, newUser) => {
    if (!newUser || newUser.bot) return;
    for (const guild of client.guilds.cache.values()) {
      let member = guild.members.cache.get(newUser.id) ?? null;
      if (!member) member = await guild.members.fetch(newUser.id).catch(() => null);
      if (!member) continue;
      await handleTransition(member).catch((err) =>
        console.error('[tagstrike] userUpdate handler failed:', err.message)
      );
    }
  });

  // Role grants/strips can hand someone the staff gate role mid-flicker —
  // catch that edge too so a brand-new staffer already missing the tag
  // still starts the clock instead of slipping through.
  client.on('guildMemberUpdate', async (_oldMember, newMember) => {
    await handleTransition(newMember).catch((err) =>
      console.error('[tagstrike] guildMemberUpdate handler failed:', err.message)
    );
  });

  // Re-arm every pending clock after a restart. Overdue ones resolve
  // immediately (delay clamps to 0 in arm()) instead of waiting for a fresh
  // tag event that may never come.
  function rearmPending() {
    const pending = loadState().pending;
    for (const p of pending) arm(p.guildId, p.userId, p.deadlineAt);
    console.log(`[tagstrike] re-armed ${pending.length} pending tag-strike deadline(s).`);
  }

  if (client.isReady()) {
    rearmPending();
  } else {
    client.once('clientReady', rearmPending);
  }

  console.log('[tagstrike] server tag punishment watchdog attached (message-only, no role actions).');
}

module.exports = { attachTagStrike };
