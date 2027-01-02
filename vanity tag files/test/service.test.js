'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  Collection,
  PermissionsBitField,
  PermissionFlagsBits,
  ChannelType,
} = require('discord.js');

const { Store } = require('../src/store');
const { TagRoleService, emptyStats } = require('../src/service');

const GUILD_ID = '111111111111111111';
const ROLE_ID = 'role-tag';
const LOG_ID = 'log-channel';
const BOT_ID = 'bot-user';

const quietLogger = { log() {}, warn() {}, error() {} };

function makeRole({ id = ROLE_ID, position = 2, managed = false, name = 'Tag Wearer' } = {}) {
  return {
    id,
    name,
    position,
    managed,
    toString() {
      return `<@&${this.id}>`;
    },
  };
}

function makeChannel(id = LOG_ID) {
  const sent = [];
  return {
    id,
    type: ChannelType.GuildText,
    sent,
    isTextBased: () => true,
    permissionsFor: () => new PermissionsBitField([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks]),
    async send(payload) {
      sent.push(payload);
      return { id: `msg-${sent.length}` };
    },
  };
}

function makeMember({ id, bot = false, primaryGuild = null, roleIds = [], guild = null } = {}) {
  const roles = new Set(roleIds);
  const member = {
    id,
    guild,
    user: { id, username: `user_${id}`, bot, primaryGuild },
    roles: {
      cache: {
        has: (roleId) => roles.has(roleId),
      },
      async add(role) {
        roles.add(typeof role === 'string' ? role : role.id);
      },
      async remove(role) {
        roles.delete(typeof role === 'string' ? role : role.id);
      },
    },
    _roleIds: roles,
    toString() {
      return `<@${this.id}>`;
    },
  };
  return member;
}

function makeHarness({ rolePosition = 2, removeWhenMissing = true, now = () => 1_000_000, sleep = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tagrole-service-'));
  const store = new Store(path.join(dir, 'db.json'));
  const role = makeRole({ position: rolePosition });
  const logChannel = makeChannel();
  const me = {
    id: BOT_ID,
    permissions: new PermissionsBitField([PermissionFlagsBits.ManageRoles]),
    roles: { highest: { position: 10 } },
  };
  const membersCache = new Collection();
  const guild = {
    id: GUILD_ID,
    name: 'Test Server',
    ownerId: 'owner-user',
    roles: {
      cache: new Collection([[role.id, role]]),
      async fetch(id) {
        return this.cache.get(id) ?? null;
      },
    },
    channels: {
      cache: new Collection([[logChannel.id, logChannel]]),
      async fetch(id) {
        return this.cache.get(id) ?? null;
      },
    },
    members: {
      me,
      cache: membersCache,
      async fetch() {
        throw new Error('fetch() should be mocked per test');
      },
      async fetchMe() {
        return me;
      },
    },
  };
  const service = new TagRoleService({
    store,
    logger: quietLogger,
    now,
    ...(sleep ? { sleep } : {}),
  });
  const config = service.configureGuild(guild, {
    role,
    logChannelId: logChannel.id,
    removeWhenMissing,
    scanIntervalMinutes: 30,
  });
  return { dir, store, service, role, logChannel, me, guild, membersCache, config };
}

function cleanup(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

async function dispose(h) {
  await h.store.flush();
  cleanup(h.dir);
}

function wearingGuild(guildId = GUILD_ID, tag = 'TAG') {
  return { identityGuildId: guildId, identityEnabled: true, tag };
}

test('syncMember: adds the role for a tag wearer and logs it once', async () => {
  const h = makeHarness();
  const member = makeMember({
    id: 'member-1',
    primaryGuild: { identityGuildId: GUILD_ID, identityEnabled: true, tag: 'TAG' },
    guild: h.guild,
  });

  const result = await h.service.syncMember(h.guild, member, { source: 'event' });
  assert.equal(result.action, 'added');
  assert.equal(member._roleIds.has(ROLE_ID), true);
  assert.equal(h.store.getGuild(GUILD_ID).stats.totalAdded, 1);
  assert.equal(h.logChannel.sent.length, 1);
  assert.deepEqual(h.logChannel.sent[0].allowedMentions, { parse: [] });
  assert.match(h.logChannel.sent[0].embeds[0].toJSON().title, /Role assigned/);

  const again = await h.service.syncMember(h.guild, member, { source: 'event' });
  assert.equal(again.action, 'none');
  assert.equal(h.store.getGuild(GUILD_ID).stats.totalAdded, 1);
  assert.equal(h.logChannel.sent.length, 1);

  await dispose(h);
});

test('syncMember: removes the role when the tag is removed or hidden', async () => {
  const h = makeHarness();
  const primaryGuild = { identityGuildId: GUILD_ID, identityEnabled: true, tag: 'TAG' };
  const member = makeMember({ id: 'member-1', primaryGuild, roleIds: [ROLE_ID], guild: h.guild });

  primaryGuild.identityEnabled = false;
  const hidden = await h.service.syncMember(h.guild, member, { source: 'event' });
  assert.equal(hidden.action, 'removed');
  assert.equal(member._roleIds.has(ROLE_ID), false);
  assert.equal(h.store.getGuild(GUILD_ID).stats.totalRemoved, 1);
  assert.equal(h.logChannel.sent.length, 1);
  assert.match(h.logChannel.sent[0].embeds[0].toJSON().title, /Role removed/);

  member._roleIds.add(ROLE_ID);
  primaryGuild.identityEnabled = true;
  primaryGuild.identityGuildId = '999999999999999999';
  const otherGuild = await h.service.syncMember(h.guild, member, { source: 'event' });
  assert.equal(otherGuild.action, 'removed');
  assert.equal(member._roleIds.has(ROLE_ID), false);

  await dispose(h);
});

test('syncMember: keeps the role when removeWhenMissing is off', async () => {
  const h = makeHarness({ removeWhenMissing: false });
  const member = makeMember({ id: 'member-1', primaryGuild: null, roleIds: [ROLE_ID], guild: h.guild });

  const result = await h.service.syncMember(h.guild, member, { source: 'event' });
  assert.equal(result.action, 'none');
  assert.equal(member._roleIds.has(ROLE_ID), true);
  assert.equal(h.logChannel.sent.length, 0);

  await dispose(h);
});

test('syncMember: never touches bots', async () => {
  const h = makeHarness();
  const bot = makeMember({
    id: 'other-bot',
    bot: true,
    primaryGuild: { identityGuildId: GUILD_ID, identityEnabled: true, tag: 'TAG' },
    guild: h.guild,
  });

  const result = await h.service.syncMember(h.guild, bot, { source: 'event' });
  assert.equal(result.action, 'none');
  assert.equal(result.reason, 'bot');
  assert.equal(bot._roleIds.has(ROLE_ID), false);
  assert.equal(h.logChannel.sent.length, 0);

  await dispose(h);
});

test('syncMember: fails cleanly when the role is above the bot', async () => {
  const h = makeHarness({ rolePosition: 20 });
  const member = makeMember({
    id: 'member-1',
    primaryGuild: { identityGuildId: GUILD_ID, identityEnabled: true, tag: 'TAG' },
    guild: h.guild,
  });

  const result = await h.service.syncMember(h.guild, member, { source: 'event' });
  assert.equal(result.action, 'failed');
  assert.match(result.error, /higher than or equal/i);
  assert.equal(member._roleIds.has(ROLE_ID), false);
  assert.equal(h.logChannel.sent.length, 0);
  assert.equal(h.store.getGuild(GUILD_ID).stats.totalAdded, 0);

  await dispose(h);
});

test('syncMember: does nothing when TagRole is disabled', async () => {
  const h = makeHarness();
  h.service.updateEnabled(GUILD_ID, false);
  const member = makeMember({
    id: 'member-1',
    primaryGuild: { identityGuildId: GUILD_ID, identityEnabled: true, tag: 'TAG' },
    guild: h.guild,
  });

  const result = await h.service.syncMember(h.guild, member, { source: 'event' });
  assert.equal(result.action, 'none');
  assert.equal(result.reason, 'disabled');
  assert.equal(member._roleIds.has(ROLE_ID), false);

  await dispose(h);
});

test('checkMember: refreshes the member, grants the role and reports the tag', async () => {
  const h = makeHarness();
  const fresh = makeMember({
    id: 'member-1',
    primaryGuild: { identityGuildId: GUILD_ID, identityEnabled: true, tag: 'TAG' },
    guild: h.guild,
  });
  h.guild.members.fetch = async () => fresh;

  const result = await h.service.checkMember(h.guild, makeMember({ id: 'member-1' }));
  assert.equal(result.member, fresh);
  assert.equal(result.tag.state, 'wearing');
  assert.equal(result.action, 'added');
  assert.equal(result.hasRole, true);
  assert.equal(fresh._roleIds.has(ROLE_ID), true);
  assert.equal(h.logChannel.sent.length, 1);

  await dispose(h);
});

test('checkMember: reports disabled config without changing roles', async () => {
  const h = makeHarness();
  h.service.updateEnabled(GUILD_ID, false);
  const fresh = makeMember({
    id: 'member-1',
    primaryGuild: { identityGuildId: GUILD_ID, identityEnabled: true, tag: 'TAG' },
    guild: h.guild,
  });
  h.guild.members.fetch = async () => fresh;

  const result = await h.service.checkMember(h.guild, makeMember({ id: 'member-1' }));
  assert.equal(result.action, 'disabled');
  assert.equal(result.hasRole, false);
  assert.equal(fresh._roleIds.has(ROLE_ID), false);
  assert.equal(h.logChannel.sent.length, 0);

  await dispose(h);
});

test('describeHealth: reports role hierarchy and cache summary correctly', async () => {
  const h = makeHarness();
  const good = h.service.describeHealth(h.guild, h.store.getGuild(GUILD_ID));
  assert.equal(good.ok, true);
  assert.equal(good.issues.length, 0);

  h.role.position = 20;
  const bad = h.service.describeHealth(h.guild, h.store.getGuild(GUILD_ID));
  assert.equal(bad.ok, false);
  assert.match(bad.issues.join(' '), /above the bot/i);

  const wearer = makeMember({
    id: 'member-1',
    primaryGuild: { identityGuildId: GUILD_ID, identityEnabled: true, tag: 'TAG' },
    guild: h.guild,
  });
  const wearerWithRole = makeMember({
    id: 'member-2',
    primaryGuild: { identityGuildId: GUILD_ID, identityEnabled: true, tag: 'TAG' },
    roleIds: [ROLE_ID],
    guild: h.guild,
  });
  const bot = makeMember({
    id: 'other-bot',
    bot: true,
    primaryGuild: { identityGuildId: GUILD_ID, identityEnabled: true, tag: 'TAG' },
    guild: h.guild,
  });
  h.membersCache.set(wearer.id, wearer);
  h.membersCache.set(wearerWithRole.id, wearerWithRole);
  h.membersCache.set(bot.id, bot);

  const summary = h.service.cacheSummary(h.guild, h.store.getGuild(GUILD_ID));
  assert.deepEqual(summary, { cachedMembers: 2, wearing: 2, withRole: 1, eligibleWithoutRole: 1 });

  await dispose(h);
});

test('configureGuild: keeps stats for the same role and resets them for a new role', async () => {
  const h = makeHarness();
  h.store.updateGuild(GUILD_ID, (config) => {
    config.stats = { ...emptyStats(), totalAdded: 4 };
  });

  const sameRole = h.service.configureGuild(h.guild, {
    role: h.role,
    logChannelId: LOG_ID,
    removeWhenMissing: true,
    scanIntervalMinutes: 15,
  });
  assert.equal(sameRole.stats.totalAdded, 4);
  assert.equal(sameRole.scanIntervalMinutes, 15);

  const otherRole = makeRole({ id: 'role-other', name: 'Other Role' });
  const differentRole = h.service.configureGuild(h.guild, {
    role: otherRole,
    logChannelId: LOG_ID,
    removeWhenMissing: true,
    scanIntervalMinutes: 15,
  });
  assert.equal(differentRole.stats.totalAdded, 0);
  assert.equal(differentRole.roleId, 'role-other');

  await dispose(h);
});

test('scanGuild: syncs every human member, updates stats and posts one summary log', async () => {
  const h = makeHarness();
  const wearer = makeMember({ id: 'member-wear', primaryGuild: wearingGuild(), guild: h.guild });
  const leaver = makeMember({ id: 'member-left', primaryGuild: null, roleIds: [ROLE_ID], guild: h.guild });
  const bystander = makeMember({ id: 'member-none', primaryGuild: null, guild: h.guild });
  const bot = makeMember({ id: 'other-bot', bot: true, primaryGuild: wearingGuild(), guild: h.guild });
  h.guild.members.fetch = async (options) => {
    assert.deepEqual(options, { time: 300_000 });
    return new Collection([wearer, leaver, bystander, bot].map((member) => [member.id, member]));
  };

  const result = await h.service.scanGuild(h.guild, { trigger: 'manual' });
  assert.equal(result.checked, 3);
  assert.equal(result.matched, 1);
  assert.equal(result.added, 1);
  assert.equal(result.removed, 1);
  assert.equal(result.failed, 0);
  assert.equal(wearer._roleIds.has(ROLE_ID), true);
  assert.equal(leaver._roleIds.has(ROLE_ID), false);
  assert.equal(bystander._roleIds.has(ROLE_ID), false);
  assert.equal(bot._roleIds.has(ROLE_ID), false);

  assert.equal(h.logChannel.sent.length, 1);
  assert.match(h.logChannel.sent[0].embeds[0].toJSON().title, /scan complete/i);

  const stats = h.store.getGuild(GUILD_ID).stats;
  assert.equal(stats.totalScans, 1);
  assert.equal(stats.lastScanChecked, 3);
  assert.equal(stats.lastScanMatched, 1);
  assert.equal(stats.lastScanAdded, 1);
  assert.equal(stats.lastScanRemoved, 1);
  assert.equal(stats.lastScanFailed, 0);
  assert.equal(stats.totalAdded, 1);
  assert.equal(stats.totalRemoved, 1);

  await dispose(h);
});

test('scanGuild: retries after a gateway rate limit and waits before the next full-member request', async () => {
  const sleeps = [];
  const h = makeHarness({ sleep: async (ms) => { sleeps.push(ms); } });
  let calls = 0;
  h.guild.members.fetch = async () => {
    calls += 1;
    if (calls === 1) {
      const err = new Error('Request with opcode 8 was rate limited. Retry after 2 seconds.');
      err.name = 'GatewayRateLimitError';
      err.data = { opcode: 8, retry_after: 2 };
      throw err;
    }
    return new Collection();
  };

  const first = await h.service.scanGuild(h.guild, { trigger: 'manual' });
  assert.equal(first.checked, 0);
  assert.equal(calls, 2);
  assert.deepEqual(sleeps, [3000]);

  await h.service.scanGuild(h.guild, { trigger: 'manual' });
  assert.equal(calls, 3);
  assert.deepEqual(sleeps, [3000, 30500]);

  await dispose(h);
});

test('handleUserUpdate: fetches an uncached member and syncs their tag role', async () => {
  const h = makeHarness();
  h.service.client = { guilds: { cache: new Map([[GUILD_ID, h.guild]]) } };
  const fresh = makeMember({ id: 'member-1', primaryGuild: wearingGuild(), guild: h.guild });
  const fetched = [];
  h.guild.members.fetch = async (id) => {
    fetched.push(id);
    return fresh;
  };

  await h.service.handleUserUpdate(null, { id: 'member-1', bot: false });
  assert.deepEqual(fetched, ['member-1']);
  assert.equal(fresh._roleIds.has(ROLE_ID), true);
  assert.equal(h.store.getGuild(GUILD_ID).stats.totalAdded, 1);
  assert.equal(h.logChannel.sent.length, 1);

  await dispose(h);
});

test('handleMemberUpdate: re-applies the role when it was removed while the tag is still worn', async () => {
  const h = makeHarness();
  const member = makeMember({ id: 'member-3', primaryGuild: wearingGuild(), guild: h.guild });

  await h.service.handleMemberUpdate(null, member);
  assert.equal(member._roleIds.has(ROLE_ID), true);
  assert.equal(h.store.getGuild(GUILD_ID).stats.totalAdded, 1);

  await dispose(h);
});

test('handleMemberJoin: refreshes the joining member so a primary_guild missing from the gateway payload is picked up', async () => {
  const h = makeHarness();
  const fresh = makeMember({ id: 'member-2', primaryGuild: wearingGuild(), guild: h.guild });
  const stale = makeMember({ id: 'member-2', primaryGuild: null, guild: h.guild });
  const calls = [];
  h.guild.members.fetch = async (options) => {
    calls.push(options);
    return fresh;
  };

  await h.service.handleMemberJoin(stale);
  assert.deepEqual(calls, [{ user: 'member-2' }]);
  assert.equal(fresh._roleIds.has(ROLE_ID), true);
  assert.equal(stale._roleIds.has(ROLE_ID), false);
  assert.equal(h.logChannel.sent.length, 1);

  await dispose(h);
});
