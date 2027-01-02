'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { isWearingServerTag, describeServerTag, planRoleChange } = require('../src/tag');
const { Store } = require('../src/store');
const { buildSlashCommandJSON } = require('../src/commands');
const ui = require('../src/ui');

const GUILD_ID = '111111111111111111';

function userWith(primaryGuild) {
  return { id: '222222222222222222', username: 'tester', bot: false, primaryGuild };
}

function assertValidEmbed(embed, label) {
  const data = embed.toJSON();
  if (data.title) assert.ok(data.title.length <= 256, `${label}: title too long`);
  if (data.description) assert.ok(data.description.length <= 4096, `${label}: description too long (${data.description.length})`);
  const fields = data.fields || [];
  assert.ok(fields.length <= 25, `${label}: too many fields (${fields.length})`);
  for (const field of fields) {
    assert.ok(field.name.length >= 1 && field.name.length <= 256, `${label}: bad field name "${field.name}"`);
    assert.ok(field.value.length >= 1 && field.value.length <= 1024, `${label}: field "${field.name}" value too long (${field.value.length})`);
  }
  const total = (data.title || '').length + (data.description || '').length + (data.footer?.text || '').length +
    fields.reduce((sum, field) => sum + field.name.length + field.value.length, 0);
  assert.ok(total <= 6000, `${label}: embed total too long (${total})`);
}

test('isWearingServerTag: only matches this guild with the identity enabled', () => {
  assert.equal(isWearingServerTag(userWith({ identityGuildId: GUILD_ID, identityEnabled: true, tag: 'TAG' }), GUILD_ID), true);
  assert.equal(isWearingServerTag(userWith({ identityGuildId: GUILD_ID, identityEnabled: false, tag: 'TAG' }), GUILD_ID), false);
  assert.equal(isWearingServerTag(userWith({ identityGuildId: GUILD_ID, identityEnabled: null, tag: 'TAG' }), GUILD_ID), false);
  assert.equal(isWearingServerTag(userWith({ identityGuildId: '999999999999999999', identityEnabled: true, tag: 'OTH' }), GUILD_ID), false);
  assert.equal(isWearingServerTag(userWith(null), GUILD_ID), false);
  assert.equal(isWearingServerTag({ id: '1' }, GUILD_ID), false);
  assert.equal(isWearingServerTag(null, GUILD_ID), false);
  assert.equal(isWearingServerTag(userWith({ identityGuildId: GUILD_ID, identityEnabled: true }), ''), false);
});

test('describeServerTag: reports wearing, hidden, other and none states', () => {
  assert.equal(describeServerTag(userWith({ identityGuildId: GUILD_ID, identityEnabled: true, tag: 'TAG' }), GUILD_ID).state, 'wearing');
  assert.equal(describeServerTag(userWith({ identityGuildId: GUILD_ID, identityEnabled: false, tag: 'TAG' }), GUILD_ID).state, 'hidden');
  assert.equal(describeServerTag(userWith({ identityGuildId: '999', identityEnabled: true, tag: 'OTH' }), GUILD_ID).state, 'other');
  assert.equal(describeServerTag(userWith(null), GUILD_ID).state, 'none');

  const wearing = describeServerTag(userWith({ identityGuildId: GUILD_ID, identityEnabled: true, tag: 'TAG' }), GUILD_ID);
  assert.equal(wearing.wearing, true);
  assert.equal(wearing.tag, 'TAG');
  assert.match(wearing.message, /TAG/);
});

test('planRoleChange: decides add, remove and no-op correctly', () => {
  assert.equal(planRoleChange({ wearing: true, hasRole: false, removeWhenMissing: true }), 'add');
  assert.equal(planRoleChange({ wearing: true, hasRole: true, removeWhenMissing: true }), 'none');
  assert.equal(planRoleChange({ wearing: false, hasRole: true, removeWhenMissing: true }), 'remove');
  assert.equal(planRoleChange({ wearing: false, hasRole: true, removeWhenMissing: false }), 'none');
  assert.equal(planRoleChange({ wearing: false, hasRole: false, removeWhenMissing: true }), 'none');
});

test('Store: persists, updates and deletes guild configs atomically', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tagrole-store-'));
  const file = path.join(dir, 'tagrole.json');

  const store = new Store(file);
  assert.equal(store.getGuild(GUILD_ID), null);

  const config = {
    enabled: true,
    roleId: 'role-1',
    logChannelId: null,
    removeWhenMissing: true,
    scanIntervalMinutes: 30,
    createdAt: 1,
    updatedAt: 1,
    stats: { totalAdded: 0, totalRemoved: 0, totalScans: 0 },
  };
  store.setGuild(GUILD_ID, config);
  store.updateGuild(GUILD_ID, (data) => {
    data.stats.totalAdded = 3;
  });
  assert.equal(store.getGuild(GUILD_ID).stats.totalAdded, 3);
  await store.flush();

  const reloaded = new Store(file);
  assert.equal(reloaded.getGuild(GUILD_ID).roleId, 'role-1');
  assert.equal(reloaded.getGuild(GUILD_ID).stats.totalAdded, 3);

  assert.equal(reloaded.deleteGuild(GUILD_ID), true);
  assert.equal(reloaded.deleteGuild(GUILD_ID), false);
  await reloaded.flush();

  const empty = new Store(file);
  assert.equal(empty.getGuild(GUILD_ID), null);

  fs.writeFileSync(file, '{ not valid json');
  const recovered = new Store(file);
  assert.equal(recovered.getGuild(GUILD_ID), null);
  assert.ok(fs.readdirSync(dir).some((name) => name.startsWith('tagrole.json.broken-')));

  fs.rmSync(dir, { recursive: true, force: true });
});

test('Slash command JSON: /tagrole has the expected subcommands and valid limits', () => {
  const payload = buildSlashCommandJSON();
  assert.equal(payload.name, 'tagrole');
  assert.equal(payload.description.length <= 100, true);
  assert.equal(payload.contexts.includes(0), true);
  const names = payload.options.map((option) => option.name);
  assert.deepEqual(names, ['setup', 'logs', 'status', 'check', 'scan', 'enable', 'disable', 'reset', 'help']);
  for (const sub of payload.options) {
    assert.equal(sub.type, 1);
    assert.ok(sub.description.length <= 100);
    for (const option of sub.options || []) {
      assert.ok(option.description.length <= 100, `${sub.name}.${option.name} description too long`);
    }
  }
});

test('UI embeds stay within Discord embed limits', () => {
  const guild = { id: GUILD_ID, name: 'Test Server' };
  const config = {
    enabled: true,
    roleId: 'role-1',
    logChannelId: 'log-1',
    removeWhenMissing: true,
    scanIntervalMinutes: 30,
    stats: {
      totalAdded: 12,
      totalRemoved: 3,
      totalScans: 4,
      lastScanAt: Date.now(),
      lastScanMs: 4200,
      lastScanChecked: 100,
      lastScanMatched: 7,
      lastScanAdded: 2,
      lastScanRemoved: 1,
      lastScanFailed: 0,
      lastScanTrigger: 'manual',
    },
  };
  const scan = {
    trigger: 'setup',
    checked: 100,
    matched: 7,
    added: 2,
    removed: 1,
    failed: 0,
    unchanged: 97,
    durationMs: 4200,
    changes: [{ id: '222', action: 'added', tag: 'TAG' }],
    failures: [],
  };
  const health = { ok: true, issues: [], role: { id: 'role-1' } };
  const cache = { cachedMembers: 100, wearing: 7, withRole: 6, eligibleWithoutRole: 1 };
  const member = { id: '222', user: { username: 'tester' } };

  const embeds = {
    setup: ui.setupSavedEmbed(guild, config, { scan, previousRoleId: 'old-role' }),
    setupError: ui.setupSavedEmbed(guild, config, { scanError: 'Something went wrong.' }),
    logsOn: ui.logsUpdatedEmbed({ id: 'log-1' }),
    logsOff: ui.logsUpdatedEmbed(null),
    notConfigured: ui.notConfiguredEmbed(),
    status: ui.statusEmbed(guild, config, health, cache),
    statusIssues: ui.statusEmbed(guild, config, {
      ok: false,
      issues: ['Bot is missing the **Manage Roles** permission.', 'Configured role is above the bot’s highest role.'],
      role: null,
    }, cache),
    checkAdded: ui.checkResultEmbed(member, {
      tag: { state: 'wearing', wearing: true, tag: 'TAG' },
      action: 'added',
      error: null,
      roleId: 'role-1',
      hasRole: true,
      removeWhenMissing: true,
    }),
    checkNone: ui.checkResultEmbed(member, {
      tag: { state: 'none', wearing: false, tag: null },
      action: 'none',
      error: null,
      roleId: 'role-1',
      hasRole: false,
      removeWhenMissing: true,
    }),
    checkUnconfigured: ui.checkResultEmbed(member, {
      tag: { state: 'none', wearing: false, tag: null },
      action: 'unconfigured',
      error: null,
      roleId: null,
      hasRole: false,
      removeWhenMissing: true,
    }),
    checkFailed: ui.checkResultEmbed(member, {
      tag: { state: 'other', wearing: false, tag: 'OTH' },
      action: 'failed',
      error: 'Discord denied the role update (Missing Permissions).',
      roleId: 'role-1',
      hasRole: false,
      removeWhenMissing: true,
    }),
    scan: ui.scanResultEmbed(scan),
    scanFailures: ui.scanResultEmbed({
      ...scan,
      failed: 2,
      failures: [{ id: '333', error: 'Missing Permissions' }, { id: '444', error: 'Missing Access' }],
    }),
    resetConfirm: ui.resetConfirmEmbed(guild, config),
    resetCancelled: ui.resetCancelledEmbed(),
    resetDone: ui.resetDoneEmbed(),
    help: ui.helpEmbed({ application: { id: '999999999999999999' } }),
  };

  for (const [label, embed] of Object.entries(embeds)) assertValidEmbed(embed, label);
});
