'use strict';

const { PermissionFlagsBits } = require('discord.js');
const { COLORS } = require('./config');
const theme = require('./theme');
const { UserError } = require('./errors');
const { isWearingServerTag, describeServerTag, planRoleChange } = require('./tag');
const { getVerification, isVanityVerified } = require('./vanity');

const MEMBER_REQUEST_COOLDOWN_MS = 30_500;

function emptyStats() {
  return {
    totalAdded: 0,
    totalRemoved: 0,
    totalScans: 0,
    lastScanAt: null,
    lastScanMs: 0,
    lastScanChecked: 0,
    lastScanMatched: 0,
    lastScanVerified: 0,
    lastScanAdded: 0,
    lastScanRemoved: 0,
    lastScanFailed: 0,
    lastScanTrigger: null,
  };
}

/** Returns a problem description when the bot cannot post embeds in a channel. */
function channelIssue(guild, me, channelId, label) {
  const channel = guild.channels?.cache?.get(channelId) ?? null;
  if (!channel) return `${label} is missing, archived, or not cached.`;
  if (me && typeof channel.permissionsFor === 'function') {
    try {
      const permissions = channel.permissionsFor(me);
      const needed = [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks,
      ];
      if (!permissions || !permissions.has(needed)) {
        return `Bot cannot send embeds in the ${label.toLowerCase()}.`;
      }
    } catch {
      return `Could not check permissions in the ${label.toLowerCase()}.`;
    }
  }
  return null;
}

function isGatewayRateLimited(err) {
  if (!err) return false;
  if (err.name === 'GatewayRateLimitError') return true;
  return Boolean(err.data && err.data.retry_after !== undefined && /rate.?limit/i.test(String(err.message || '')));
}

function roleActionError(err, action) {
  const code = err?.code;
  if (code === 50013) {
    return 'Discord denied the role update (Missing Permissions). Make sure I have Manage Roles and that my highest role is above the tag role.';
  }
  if (code === 50001) {
    return 'Discord denied the role update (Missing Access). Make sure I can manage the tag role.';
  }
  if (code === 10011) return 'The configured tag role no longer exists.';
  if (code === 10007) return 'That member is no longer in this server.';
  return `Discord rejected the role ${action === 'add' ? 'addition' : 'removal'}: ${err?.message || 'unknown error'}`;
}

class TagRoleService {
  constructor({
    client = null,
    store,
    logger = console,
    now = () => Date.now(),
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    scanOnStart = true,
    scanIntervalDefault = 30,
    startupDelayMs = 4000,
    tickMs = 60_000,
  }) {
    if (!store) throw new Error('TagRoleService requires a store.');
    this.client = client;
    this.store = store;
    this.logger = logger;
    this.now = now;
    this.sleep = sleep;
    this.scanOnStart = scanOnStart;
    this.scanIntervalDefault = scanIntervalDefault;
    this.startupDelayMs = startupDelayMs;
    this.tickMs = tickMs;

    this._memberQueues = new Map();
    this._scans = new Map();
    this._lastMemberRequestAt = new Map();
    this._lastScanAttemptAt = new Map();
    this._timers = new Set();
    this._ticker = null;
  }

  // ── Validation ────────────────────────────────────────────────────────────

  validateScanInterval(minutes) {
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440) {
      throw new UserError('Scan interval must be a whole number between 0 and 1440 minutes.');
    }
    if (minutes > 0 && minutes < 5) {
      throw new UserError('Scan interval must be **0** (off) or at least **5 minutes**. Discord limits how often a bot can request every member.');
    }
  }

  async validateRole(guild, role) {
    if (!guild) throw new UserError('This can only be used inside a server.');
    if (!role) throw new UserError('Choose a role to use as the tag role.');

    const me = guild.members?.me ?? (await guild.members?.fetchMe?.().catch(() => null)) ?? null;
    if (!me) {
      throw new UserError('I could not load my own member in this server. Make sure the bot has been invited properly.');
    }

    if (!me.permissions?.has(PermissionFlagsBits.ManageRoles)) {
      throw new UserError('I need the **Manage Roles** permission to give or remove the tag role.');
    }

    if (role.id === guild.id) {
      throw new UserError('The **@everyone** role cannot be used as the tag role.');
    }

    if (role.managed) {
      throw new UserError(`**${theme.truncate(role.name || 'That role', 80)}** is managed by an integration or booster status and cannot be assigned by a bot. Pick a normal role.`);
    }

    const isOwner = me.id === guild.ownerId;
    if (!isOwner && role.position >= me.roles.highest.position) {
      throw new UserError(
        `**${theme.truncate(role.name || 'That role', 80)}** is higher than or equal to my highest role. Move my role above it in **Server Settings → Roles**, then try again.`,
      );
    }

    return me;
  }

  validateLogChannel(guild, channel) {
    if (!channel) return;

    if (typeof channel.isTextBased !== 'function' || !channel.isTextBased() || typeof channel.send !== 'function') {
      throw new UserError(`<#${channel.id}> is not a text channel I can send messages to. Pick a different log channel.`);
    }

    const me = guild.members?.me;
    if (me && typeof channel.permissionsFor === 'function') {
      let permissions = null;
      try {
        permissions = channel.permissionsFor(me);
      } catch {
        permissions = null;
      }
      const needed = [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks,
      ];
      if (!permissions || !permissions.has(needed)) {
        throw new UserError(
          `I need **View Channel**, **Send Messages**, and **Embed Links** in <#${channel.id}> to use it as the log channel.`,
        );
      }
    }
  }

  async validateSetup(guild, { role, logChannel = null, scanIntervalMinutes }) {
    this.validateScanInterval(scanIntervalMinutes);
    await this.validateRole(guild, role);
    if (logChannel) this.validateLogChannel(guild, logChannel);
  }

  // ── Configuration ─────────────────────────────────────────────────────────

  configureGuild(guild, { role, logChannelId = null, removeWhenMissing = true, scanIntervalMinutes }) {
    const existing = this.store.getGuild(guild.id);
    const now = this.now();
    const config = {
      enabled: true,
      roleId: role.id,
      logChannelId,
      removeWhenMissing: removeWhenMissing !== false,
      scanIntervalMinutes,
      reviewChannelId: existing?.reviewChannelId ?? null,
      verifications: existing?.verifications ?? {},
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      stats: existing && existing.roleId === role.id ? existing.stats : emptyStats(),
    };
    this.store.setGuild(guild.id, config);
    return config;
  }

  updateLogChannel(guildId, channelId) {
    return this.store.updateGuild(guildId, (config) => {
      config.logChannelId = channelId || null;
      config.updatedAt = this.now();
    });
  }

  updateReviewChannel(guildId, channelId) {
    return this.store.updateGuild(guildId, (config) => {
      config.reviewChannelId = channelId || null;
      if (!config.verifications) config.verifications = {};
      config.updatedAt = this.now();
    });
  }

  updateEnabled(guildId, enabled) {
    return this.store.updateGuild(guildId, (config) => {
      config.enabled = Boolean(enabled);
      config.updatedAt = this.now();
    });
  }

  resetGuild(guildId) {
    return this.store.deleteGuild(guildId);
  }

  // ── Health / status helpers ───────────────────────────────────────────────

  describeHealth(guild, config) {
    const issues = [];
    const me = guild.members?.me ?? null;
    const role = guild.roles?.cache?.get(config.roleId) ?? null;

    if (!me) {
      issues.push('Bot member is not cached for this server.');
    } else if (!me.permissions?.has(PermissionFlagsBits.ManageRoles)) {
      issues.push('Bot is missing the **Manage Roles** permission.');
    }

    if (!role) {
      issues.push('Configured role no longer exists. Run `/tagrole setup` again.');
    } else {
      if (role.managed) issues.push('Configured role is managed by an integration or booster status.');
      if (me && me.id !== guild.ownerId && role.position >= me.roles.highest.position) {
        issues.push('Configured role is above the bot’s highest role.');
      }
    }

    if (config.logChannelId) {
      const issue = channelIssue(guild, me, config.logChannelId, 'Log channel');
      if (issue) issues.push(issue);
    }

    if (config.reviewChannelId) {
      const issue = channelIssue(guild, me, config.reviewChannelId, 'Vanity review channel');
      if (issue) issues.push(issue);
    }

    return { ok: issues.length === 0, issues, role };
  }

  cacheSummary(guild, config) {
    let cachedMembers = 0;
    let wearing = 0;
    let verified = 0;
    let withRole = 0;
    let eligibleWithoutRole = 0;

    for (const member of guild.members?.cache?.values?.() ?? []) {
      if (!member?.user || member.user.bot) continue;
      cachedMembers += 1;
      const wears = isWearingServerTag(member.user, guild.id);
      const vanity = isVanityVerified(config, member.id ?? member.user.id);
      const eligible = wears || vanity;
      const hasRole = Boolean(config.roleId && member.roles?.cache?.has(config.roleId));
      if (wears) wearing += 1;
      if (vanity) verified += 1;
      if (eligible) {
        if (hasRole) withRole += 1;
        else eligibleWithoutRole += 1;
      }
    }

    return { cachedMembers, wearing, verified, withRole, eligibleWithoutRole };
  }

  // ── Member sync ───────────────────────────────────────────────────────────

  /**
   * Serialize work per member so an event, a scan, and a manual check can never
   * race each other into adding/removing the same role twice.
   */
  syncMember(guild, member, { source = 'event', log = true } = {}) {
    const key = `${guild.id}:${member.id}`;
    const previous = this._memberQueues.get(key) ?? Promise.resolve();
    const run = previous
      .catch(() => {})
      .then(() => this._performSync(guild, member, { source, log }));
    const tail = run
      .catch(() => {})
      .finally(() => {
        if (this._memberQueues.get(key) === tail) this._memberQueues.delete(key);
      });
    this._memberQueues.set(key, tail);
    return run;
  }

  async _performSync(guild, member, { source, log }) {
    const config = this.store.getGuild(guild.id);
    if (!config || !config.enabled) {
      return { action: 'none', reason: 'disabled', roleId: config?.roleId ?? null };
    }
    if (!member?.user || member.user.bot) {
      return { action: 'none', reason: 'bot', roleId: config.roleId };
    }

    let role = guild.roles?.cache?.get(config.roleId) ?? null;
    if (!role) {
      role = await guild.roles?.fetch?.(config.roleId).catch(() => null) ?? null;
    }
    if (!role) {
      return { action: 'failed', error: 'The configured tag role no longer exists.', roleId: config.roleId };
    }

    try {
      await this.validateRole(guild, role);
    } catch (err) {
      return {
        action: 'failed',
        error: err instanceof UserError ? err.message : `Could not validate the tag role: ${err.message}`,
        roleId: config.roleId,
        roleName: role.name,
      };
    }

    const tag = describeServerTag(member.user, guild.id);
    const vanityVerified = isVanityVerified(config, member.id);
    const hasRole = member.roles.cache.has(role.id);
    const decision = planRoleChange({
      wearing: tag.wearing,
      hasRole,
      removeWhenMissing: config.removeWhenMissing,
      vanityVerified,
    });

    const baseResult = {
      wearing: tag.wearing,
      vanityVerified,
      tag: tag.tag,
      roleId: role.id,
      roleName: role.name,
      hasRole,
    };

    if (decision === 'none') {
      return { action: 'none', ...baseResult };
    }

    const reason = decision === 'add'
      ? (tag.wearing ? 'TagRole: server tag is active' : 'TagRole: bio vanity verified by staff')
      : 'TagRole: no active server tag and no verified bio vanity';

    try {
      if (decision === 'add') {
        await member.roles.add(role, reason);
      } else {
        await member.roles.remove(role, reason);
      }
    } catch (err) {
      this.logger.error?.(`[tagrole] Failed to ${decision} role ${role.id} for ${member.id} in ${guild.id}: ${err.message}`);
      return { action: 'failed', ...baseResult, error: roleActionError(err, decision) };
    }

    this.store.updateGuild(guild.id, (data) => {
      data.stats = data.stats || emptyStats();
      if (decision === 'add') data.stats.totalAdded = (data.stats.totalAdded || 0) + 1;
      else data.stats.totalRemoved = (data.stats.totalRemoved || 0) + 1;
    });

    const result = {
      action: decision === 'add' ? 'added' : 'removed',
      ...baseResult,
      hasRole: decision === 'add',
    };

    if (log) {
      const latest = this.store.getGuild(guild.id) ?? config;
      await this._logMemberAction(guild, latest, member, result, source).catch(() => {});
    }

    return result;
  }

  async checkMember(guild, member) {
    const fresh = await guild.members.fetch({ user: member.id, force: true }).catch((err) => {
      if (err?.code === 10007) throw new UserError('That user is no longer a member of this server.');
      throw new UserError('Could not refresh that member from Discord. Please try again in a moment.');
    });

    if (fresh.user?.bot) {
      return {
        member: fresh,
        tag: describeServerTag(fresh.user, guild.id),
        action: 'none',
        error: null,
        roleId: null,
        hasRole: false,
        removeWhenMissing: true,
        verification: null,
        vanityVerified: false,
      };
    }

    const tag = describeServerTag(fresh.user, guild.id);
    const config = this.store.getGuild(guild.id);
    if (!config) {
      return {
        member: fresh,
        tag,
        action: 'unconfigured',
        error: null,
        roleId: null,
        hasRole: false,
        removeWhenMissing: true,
        verification: null,
        vanityVerified: false,
      };
    }
    const verification = getVerification(config, fresh.id);
    const vanityVerified = verification?.status === 'approved';
    if (!config.enabled) {
      return {
        member: fresh,
        tag,
        action: 'disabled',
        error: null,
        roleId: config.roleId,
        hasRole: fresh.roles.cache.has(config.roleId),
        removeWhenMissing: config.removeWhenMissing,
        verification,
        vanityVerified,
      };
    }

    const result = await this.syncMember(guild, fresh, { source: 'check', log: true });
    let hasRole = fresh.roles.cache.has(config.roleId);
    if (result.action === 'added') hasRole = true;
    else if (result.action === 'removed') hasRole = false;
    const latestConfig = this.store.getGuild(guild.id) ?? config;

    return {
      member: fresh,
      tag,
      action: result.action,
      error: result.error ?? null,
      roleId: config.roleId,
      hasRole,
      removeWhenMissing: config.removeWhenMissing,
      verification: getVerification(latestConfig, fresh.id),
      vanityVerified,
    };
  }

  // ── Scanning ──────────────────────────────────────────────────────────────

  /**
   * Scan every member of a guild and sync the tag role.
   * Concurrent calls for the same guild share the running scan unless
   * `fresh` is set, in which case the caller waits for the old scan to finish
   * and then starts a new one against the latest configuration.
   */
  async scanGuild(guild, { trigger = 'manual', fresh = false } = {}) {
    const current = this._scans.get(guild.id);
    if (current) {
      if (!fresh) return current;
      await current.catch(() => {});
    }

    const run = this._runScan(guild, { trigger }).finally(() => {
      if (this._scans.get(guild.id) === run) this._scans.delete(guild.id);
    });
    this._scans.set(guild.id, run);
    return run;
  }

  async _runScan(guild, { trigger }) {
    const startedAt = this.now();
    this._lastScanAttemptAt.set(guild.id, startedAt);

    const config = this.store.getGuild(guild.id);
    if (!config) throw new UserError('This server is not configured. Run `/tagrole setup` first.');
    if (!config.enabled) throw new UserError('TagRole is disabled in this server. Run `/tagrole enable` first.');

    let role = guild.roles?.cache?.get(config.roleId) ?? null;
    if (!role) role = await guild.roles?.fetch?.(config.roleId).catch(() => null) ?? null;
    if (!role) throw new UserError('The configured role no longer exists. Run `/tagrole setup` again.');
    await this.validateRole(guild, role);

    let members;
    try {
      members = await this._fetchAllMembers(guild);
    } catch (err) {
      this.logger.error?.(`[tagrole] Member fetch failed in ${guild.id}: ${err.message}`);
      throw new UserError(`Could not fetch the member list from Discord. Try again in a minute. (\`${theme.inlineCode(err.message, 120)}\`)`);
    }

    let checked = 0;
    let matched = 0;
    let verified = 0;
    let added = 0;
    let removed = 0;
    let failed = 0;
    let unchanged = 0;
    const changes = [];
    const failures = [];

    for (const member of members.values()) {
      if (!member?.user || member.user.bot) continue;
      checked += 1;
      if (isWearingServerTag(member.user, guild.id)) matched += 1;
      if (isVanityVerified(config, member.id)) verified += 1;

      try {
        const result = await this.syncMember(guild, member, { source: trigger, log: false });
        if (result.action === 'added') {
          added += 1;
          changes.push({ id: member.id, action: 'added', tag: result.tag ?? member.user.primaryGuild?.tag ?? null });
        } else if (result.action === 'removed') {
          removed += 1;
          changes.push({ id: member.id, action: 'removed', tag: result.tag ?? member.user.primaryGuild?.tag ?? null });
        } else if (result.action === 'failed') {
          failed += 1;
          if (failures.length < 10) failures.push({ id: member.id, error: result.error || 'Unknown error' });
        } else {
          unchanged += 1;
        }
      } catch (err) {
        failed += 1;
        if (failures.length < 10) failures.push({ id: member.id, error: err.message });
        this.logger.error?.(`[tagrole] Unexpected sync error for ${member.id} in ${guild.id}:`, err);
      }
    }

    const finishedAt = this.now();
    const durationMs = Math.max(0, finishedAt - startedAt);

    this.store.updateGuild(guild.id, (data) => {
      data.stats = data.stats || emptyStats();
      data.stats.totalScans = (data.stats.totalScans || 0) + 1;
      data.stats.lastScanAt = finishedAt;
      data.stats.lastScanMs = durationMs;
      data.stats.lastScanChecked = checked;
      data.stats.lastScanMatched = matched;
      data.stats.lastScanVerified = verified;
      data.stats.lastScanAdded = added;
      data.stats.lastScanRemoved = removed;
      data.stats.lastScanFailed = failed;
      data.stats.lastScanTrigger = trigger;
    });

    const result = {
      trigger,
      checked,
      matched,
      verified,
      added,
      removed,
      failed,
      unchanged,
      durationMs,
      changes,
      failures,
    };

    const latest = this.store.getGuild(guild.id) ?? config;
    await this._logScanSummary(guild, latest, result).catch(() => {});
    return result;
  }

  async _fetchAllMembers(guild) {
    const lastRequest = this._lastMemberRequestAt.get(guild.id);
    if (lastRequest !== undefined) {
      const wait = MEMBER_REQUEST_COOLDOWN_MS - (this.now() - lastRequest);
      if (wait > 0) {
        this.logger.log?.(`[tagrole] Waiting ${Math.ceil(wait / 1000)}s before requesting members for ${guild.name ?? guild.id} (Discord rate limit).`);
        await this.sleep(wait);
      }
    }

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      this._lastMemberRequestAt.set(guild.id, this.now());
      try {
        return await guild.members.fetch({ time: 300_000 });
      } catch (err) {
        if (isGatewayRateLimited(err) && attempt < 3) {
          const secondsRaw = Number(err.data?.retry_after);
          const seconds = Number.isFinite(secondsRaw) && secondsRaw > 0 ? secondsRaw : 31;
          const waitMs = Math.min(Math.ceil(seconds * 1000) + 1000, 120_000);
          this.logger.warn?.(`[tagrole] Member request rate limited in ${guild.id}; retrying in ${(waitMs / 1000).toFixed(1)}s.`);
          await this.sleep(waitMs);
          continue;
        }
        throw err;
      }
    }

    throw new Error('Member fetch attempts exhausted.');
  }

  // ── Logging ───────────────────────────────────────────────────────────────

  async _resolveLogChannel(guild, channelId) {
    if (!channelId) return null;
    let channel = guild.channels?.cache?.get(channelId) ?? null;
    if (!channel) channel = await guild.channels?.fetch?.(channelId).catch(() => null) ?? null;
    if (!channel || typeof channel.send !== 'function') return null;
    return channel;
  }

  async _sendLog(guild, config, payload) {
    if (!config?.logChannelId) return;
    const channel = await this._resolveLogChannel(guild, config.logChannelId);
    if (!channel) return;
    try {
      await channel.send(payload);
    } catch (err) {
      this.logger.warn?.(`[tagrole] Could not send log to channel ${config.logChannelId} in ${guild.id}: ${err.message}`);
    }
  }

  async _logMemberAction(guild, config, member, result, source) {
    if (!config?.logChannelId) return;
    const added = result.action === 'added';
    let because;
    if (added) {
      because = result.wearing
        ? 'because they are wearing this server’s tag.'
        : 'because staff approved the vanity in their bio.';
    } else {
      because = 'because they are not wearing this server’s tag and do not have a staff-approved bio vanity.';
    }

    const embed = theme
      .base(
        added ? 'Role assigned' : 'Role removed',
        `${member} ${added ? 'now has' : 'no longer has'} <@&${result.roleId}> ${because}`,
      )
      .setColor(added ? COLORS.success : COLORS.danger)
      .addFields(
        { name: 'Member', value: `${member} • \`${member.user.id ?? member.id}\``, inline: false },
        { name: 'Role', value: `<@&${result.roleId}>`, inline: true },
        {
          name: 'Server tag',
          value: result.tag ? `\`${theme.inlineCode(result.tag, 12)}\`` : 'Not displayed',
          inline: true,
        },
        { name: 'Bio vanity', value: result.vanityVerified ? 'Approved by staff' : 'Not verified', inline: true },
        { name: 'Trigger', value: uiTrigger(source), inline: true },
      );

    await this._sendLog(guild, config, { embeds: [embed], allowedMentions: { parse: [] } });
  }

  async _logScanSummary(guild, config, result) {
    if (!config?.logChannelId) return;
    if (result.added + result.removed === 0 && result.failed === 0) return;

    const changed = result.added + result.removed;
    const embed = theme
      .base(
        'Tag role scan complete',
        `Checked **${result.checked}** members and made **${changed}** change${changed === 1 ? '' : 's'}${result.failed ? ` with **${result.failed}** failure${result.failed === 1 ? '' : 's'}` : ''}.`,
      )
      .setColor(result.failed ? COLORS.warning : COLORS.success)
      .addFields(
        { name: 'Wearing the tag', value: String(result.matched), inline: true },
        { name: 'Bio-verified', value: String(result.verified || 0), inline: true },
        { name: 'Roles added', value: String(result.added), inline: true },
        { name: 'Roles removed', value: String(result.removed), inline: true },
        { name: 'Failed', value: String(result.failed), inline: true },
        { name: 'Duration', value: theme.formatDuration(result.durationMs), inline: true },
        { name: 'Trigger', value: uiTrigger(result.trigger), inline: true },
      );

    if (result.changes.length) {
      const lines = result.changes.slice(0, 10).map((change) => {
        const sign = change.action === 'added' ? '＋' : '－';
        const tag = change.tag ? ` (tag \`${theme.inlineCode(change.tag, 8)}\`)` : '';
        return `${sign} <@${change.id}>${tag}`;
      });
      if (result.changes.length > 10) lines.push(`…and ${result.changes.length - 10} more`);
      embed.addFields({ name: 'Changes', value: theme.truncate(lines.join('\n'), 1024) });
    }

    if (result.failures.length) {
      const lines = result.failures.slice(0, 5).map((failure) => `• <@${failure.id}> — ${theme.truncate(failure.error, 160)}`);
      embed.addFields({ name: 'Errors', value: theme.truncate(lines.join('\n'), 1024) });
    }

    await this._sendLog(guild, config, { embeds: [embed], allowedMentions: { parse: [] } });
  }

  // ── Event handlers ────────────────────────────────────────────────────────

  async handleUserUpdate(_oldUser, newUser) {
    if (!this.client || !newUser || newUser.bot) return;
    for (const guild of this.client.guilds.cache.values()) {
      const config = this.store.getGuild(guild.id);
      if (!config?.enabled) continue;
      try {
        let member = guild.members.cache.get(newUser.id) ?? null;
        if (!member) {
          // Large servers only cache members Discord has sent us. A profile
          // update can arrive for an uncached (often offline) member, so fetch
          // that member once instead of waiting for the next catch-up scan.
          member = (await guild.members.fetch(newUser.id).catch(() => null)) ?? null;
        }
        if (!member) continue;
        await this.syncMember(guild, member, { source: 'event', log: true });
      } catch (err) {
        this.logger.error?.(`[tagrole] userUpdate sync failed for ${newUser.id} in ${guild.id}:`, err);
      }
    }
  }

  async handleMemberUpdate(_oldMember, newMember) {
    if (!newMember || newMember.user?.bot) return;
    const guild = newMember.guild;
    const config = this.store.getGuild(guild.id);
    if (!config?.enabled) return;
    try {
      await this.syncMember(guild, newMember, { source: 'event', log: true });
    } catch (err) {
      this.logger.error?.(`[tagrole] guildMemberUpdate sync failed for ${newMember.id} in ${guild.id}:`, err);
    }
  }

  async handleMemberJoin(member) {
    if (!member || member.user?.bot) return;
    const guild = member.guild;
    const config = this.store.getGuild(guild.id);
    if (!config?.enabled) return;
    try {
      // GUILD_MEMBER_ADD does not always include the user's primary_guild, so
      // refresh the member once; fall back to the gateway payload if that fails.
      const fresh = (await guild.members.fetch({ user: member.id }).catch(() => null)) ?? member;
      await this.syncMember(guild, fresh, { source: 'join', log: true });
    } catch (err) {
      this.logger.error?.(`[tagrole] guildMemberAdd sync failed for ${member.id} in ${guild.id}:`, err);
    }
  }

  // ── Scheduler ─────────────────────────────────────────────────────────────

  startScheduler() {
    if (!this.client || this._ticker) return;

    this._ticker = setInterval(() => {
      this._periodicTick().catch((err) => this.logger.error?.('[tagrole] Periodic scan tick failed:', err));
    }, this.tickMs);
    this._ticker.unref?.();

    if (!this.scanOnStart) return;

    let index = 0;
    for (const guild of this.client.guilds.cache.values()) {
      const config = this.store.getGuild(guild.id);
      if (!config?.enabled) continue;

      const timer = setTimeout(() => {
        this._timers.delete(timer);
        const latest = this.store.getGuild(guild.id);
        if (!latest?.enabled) return;
        this.scanGuild(guild, { trigger: 'startup' })
          .then((result) => {
            this.logger.log?.(
              `[tagrole] Startup scan for ${guild.name ?? guild.id}: ${result.checked} checked, ${result.added} added, ${result.removed} removed, ${result.failed} failed.`,
            );
          })
          .catch((err) => {
            this.logger.warn?.(`[tagrole] Startup scan failed for ${guild.name ?? guild.id}: ${err.message}`);
          });
      }, this.startupDelayMs + index * 750);

      this._timers.add(timer);
      index += 1;
    }
  }

  async _periodicTick() {
    if (!this.client) return;
    const now = this.now();

    for (const guild of this.client.guilds.cache.values()) {
      const config = this.store.getGuild(guild.id);
      if (!config?.enabled) continue;
      const interval = Number(config.scanIntervalMinutes) || 0;
      if (interval <= 0) continue;
      if (this._scans.has(guild.id)) continue;

      const lastAttempt = this._lastScanAttemptAt.get(guild.id) ?? config.stats?.lastScanAt ?? 0;
      if (now - lastAttempt < interval * 60_000) continue;

      this.scanGuild(guild, { trigger: 'periodic' })
        .then((result) => {
          if (result.added || result.removed || result.failed) {
            this.logger.log?.(
              `[tagrole] Periodic scan for ${guild.name ?? guild.id}: ${result.checked} checked, ${result.added} added, ${result.removed} removed, ${result.failed} failed.`,
            );
          }
        })
        .catch((err) => {
          this.logger.warn?.(`[tagrole] Periodic scan failed for ${guild.name ?? guild.id}: ${err.message}`);
        });
    }
  }

  stop() {
    if (this._ticker) clearInterval(this._ticker);
    this._ticker = null;
    for (const timer of this._timers) clearTimeout(timer);
    this._timers.clear();
  }
}

/** Lazy require avoids a circular dependency between ui.js and service.js. */
function uiTrigger(trigger) {
  const { triggerLabel } = require('./ui');
  return triggerLabel(trigger);
}

module.exports = {
  TagRoleService,
  emptyStats,
  isGatewayRateLimited,
  MEMBER_REQUEST_COOLDOWN_MS,
};
