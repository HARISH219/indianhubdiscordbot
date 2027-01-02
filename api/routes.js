'use strict';

// api/routes.js — All dashboard API routes with strict RBAC.
//
// Read routes: any authenticated guild member can access.
// Write routes: requireAdmin middleware enforced on every mutating endpoint.
//
// The Express router is built by createRouter(client) so every route can
// access the live Discord.js client for guild cache lookups.

const { Router } = require('express');
const {
  authenticate,
  resolveGuildContext,
  requireAdmin,
  getAuthorizeUrl,
  exchangeCode,
  fetchDiscordUser,
  mintToken,
  setSessionCookie,
  COOKIE_NAME,
} = require('./auth');
const { loadHistory, saveHistory, ensureRecord } = require('../moderation');
const { getStats } = require('./activity-tracker');
const leaderboardDb = require('../leaderboard/db');

const STRIKE_LIMIT = 5;

// Rate-limit tracker for mutating endpoints (simple in-memory, per-user).
const rateLimits = new Map();
function rateLimit(windowMs, maxHits) {
  return (req, res, next) => {
    const key = `${req.user?.discordId}:${req.path}`;
    const now = Date.now();
    const entry = rateLimits.get(key) || { count: 0, resetAt: now + windowMs };
    if (now > entry.resetAt) { entry.count = 0; entry.resetAt = now + windowMs; }
    entry.count += 1;
    rateLimits.set(key, entry);
    if (entry.count > maxHits) {
      return res.status(429).json({ error: 'Too many requests. Please wait.' });
    }
    next();
  };
}

// Append an audit log entry to dashboard-logs.json.
const fs = require('node:fs');
const path = require('node:path');
const AUDIT_FILE = path.join(__dirname, '..', 'dashboard-logs.json');

function auditLog(who, action, detail) {
  let logs = [];
  try { logs = JSON.parse(fs.readFileSync(AUDIT_FILE, 'utf8')); } catch { logs = []; }
  logs.push({ who, action, detail, at: Date.now() });
  // Keep last 500 entries.
  if (logs.length > 500) logs = logs.slice(-500);
  fs.writeFileSync(AUDIT_FILE, JSON.stringify(logs, null, 2));
}

function createRouter(client) {
  const router = Router();
  const guildCtx = resolveGuildContext(client);

  // ── Auth routes (no guild context needed) ───────────────────────────────

  // GET /api/auth/login — redirect to Discord OAuth2.
  router.get('/auth/login', (req, res) => {
    const state = req.query.redirect || '/servers';
    res.redirect(getAuthorizeUrl(state));
  });

  // GET /api/auth/callback — exchange code, mint JWT, redirect to dashboard.
  router.get('/auth/callback', async (req, res) => {
    const { code, state } = req.query;
    if (!code) return res.status(400).json({ error: 'Missing authorization code.' });

    try {
      const tokens = await exchangeCode(code);
      const user = await fetchDiscordUser(tokens.access_token);
      const jwt = mintToken(user);
      setSessionCookie(res, jwt);
      const redirect = state || '/servers';
      res.redirect(`${process.env.DASHBOARD_URL}${redirect}`);
    } catch (err) {
      console.error('[api] OAuth callback failed:', err.message);
      res.redirect(`${process.env.DASHBOARD_URL}/login?error=callback_failed`);
    }
  });

  // GET /api/auth/me — return the authenticated user + guild context.
  router.get('/auth/me', authenticate, (req, res) => {
    res.json({
      discordId: req.user.discordId,
      username: req.user.username,
      avatar: req.user.avatar,
      // isAdmin and permissions are per-guild; call /api/guild/:id/context.
    });
  });

  // POST /api/auth/logout — clear the session cookie.
  router.post('/auth/logout', (req, res) => {
    res.clearCookie(COOKIE_NAME, { httpOnly: true, secure: true, sameSite: 'none', path: '/' });
    res.json({ ok: true });
  });

  // ── Guild context ─────────────────────────────────────────────────────────

  // GET /api/guild/:guildId/context — live RBAC context for the frontend.
  router.get('/guild/:guildId/context', authenticate, guildCtx, (req, res) => {
    const guild = req.guild;
    res.json({
      botOnline: req.botOnline,
      isAdmin: req.isAdmin,
      permissions: req.permissions,
      guild: guild ? {
        id: guild.id,
        name: guild.name,
        icon: guild.icon,
        memberCount: guild.memberCount,
        ownerId: guild.ownerId,
      } : null,
      user: {
        discordId: req.user.discordId,
        username: req.user.username,
        avatar: req.user.avatar,
        roles: req.member ? [...req.member.roles.cache.keys()] : [],
      },
    });
  });

  // ── Overview (read-only) ──────────────────────────────────────────────────

  // GET /api/guild/:guildId/overview — live KPIs + hourly activity.
  router.get('/guild/:guildId/overview', authenticate, guildCtx, (req, res) => {
    const guild = req.guild;
    const memberCount = guild?.memberCount ?? 0;
    const onlineCount = guild
      ? guild.members.cache.filter(m => m.presence?.status && m.presence.status !== 'offline').size
      : 0;

    // Real counters from the activity tracker — messages, commands, and their
    // hourly breakdown for the Active Hours chart. Tracked since the bot last
    // started; resets at UTC midnight. No guild cache needed here, so this
    // still returns data even if the bot can't see the guild right now.
    const activity = getStats(req.params.guildId);
    // 5-minute buckets (288/day) — bucket i covers minute i*5 of the UTC day.
    const hourly = activity.hourlyMessages.map((_, i) => {
      const minutes = i * 5;
      const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
      const mm = String(minutes % 60).padStart(2, '0');
      return {
        hour: `${hh}:${mm}`,
        messages: activity.hourlyMessages[i],
        voice: activity.hourlyVoice[i],
        commands: activity.hourlyCommands[i],
      };
    });

    res.json({
      botOnline: req.botOnline,
      memberCount,
      onlineCount,
      voiceCount: guild ? guild.members.cache.filter(m => m.voice?.channel).size : 0,
      messagesToday: activity.messagesToday,
      commandsToday: activity.commandsToday,
      messagesTrendPct: activity.messagesTrendPct,
      commandsTrendPct: activity.commandsTrendPct,
      hourly,
      isAdmin: req.isAdmin,
    });
  });

  // ── Leaderboard (read-only) ───────────────────────────────────────────────

  // Separate from dashboard-logs' AUDIT_FILE caching — small in-memory TTL
  // cache so a busy leaderboard tab doesn't re-run the ranking query on
  // every render. Keyed per guild/type/page/limit, 60s, no eviction needed
  // (a guild switching pages churns through at most a few dozen keys/hour).
  const LB_CACHE_TTL_MS = 60_000;
  const lbCache = new Map();

  function lbCacheGet(cacheKey) {
    const hit = lbCache.get(cacheKey);
    if (!hit) return null;
    if (Date.now() > hit.expiresAt) { lbCache.delete(cacheKey); return null; }
    return hit.payload;
  }
  function lbCacheSet(cacheKey, payload) {
    lbCache.set(cacheKey, { payload, expiresAt: Date.now() + LB_CACHE_TTL_MS });
  }

  // GET /api/guild/:guildId/leaderboard?type=messages|vc&page=1&limit=25
  router.get('/guild/:guildId/leaderboard', authenticate, guildCtx, async (req, res) => {
    if (!leaderboardDb.isConfigured()) {
      return res.status(503).json({ error: 'Leaderboard is not configured on this bot instance.' });
    }

    // Whitelisted before it ever reaches a SQL column name — see
    // leaderboard/db.js's getLeaderboard().
    const type = req.query.type === 'vc' ? 'vc' : 'messages';
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));

    const cacheKey = `${req.params.guildId}:${type}:${page}:${limit}`;
    const cached = lbCacheGet(cacheKey);
    if (cached) return res.json(cached);

    try {
      const result = await leaderboardDb.getLeaderboard(req.params.guildId, type, page, limit);
      const rows = result.rows.map((r) => {
        const member = req.guild ? req.guild.members.cache.get(r.userId) : null;
        return {
          rank: r.rank,
          userId: r.userId,
          username: member ? member.user.username : `Unknown (${r.userId})`,
          avatar: member ? member.user.displayAvatarURL({ size: 64 }) : null,
          messageCount: r.messageCount,
          vcSeconds: r.vcSeconds,
          vcFormatted: leaderboardDb.formatVcSeconds(r.vcSeconds),
        };
      });
      const payload = {
        rows,
        total: result.total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(result.total / limit)),
      };
      lbCacheSet(cacheKey, payload);
      res.json(payload);
    } catch (err) {
      console.error('[api] leaderboard query failed:', err.message);
      res.status(500).json({ error: 'Could not load the leaderboard.' });
    }
  });

  // GET /api/guild/:guildId/leaderboard/user/:userId — exact rank + stats.
  router.get('/guild/:guildId/leaderboard/user/:userId', authenticate, guildCtx, async (req, res) => {
    if (!leaderboardDb.isConfigured()) {
      return res.status(503).json({ error: 'Leaderboard is not configured on this bot instance.' });
    }
    try {
      const stats = await leaderboardDb.getUserStats(req.params.guildId, req.params.userId);
      if (!stats) return res.status(404).json({ error: 'No activity recorded for this user yet.' });
      const member = req.guild ? req.guild.members.cache.get(req.params.userId) : null;
      res.json({
        userId: req.params.userId,
        username: member ? member.user.username : `Unknown (${req.params.userId})`,
        avatar: member ? member.user.displayAvatarURL({ size: 64 }) : null,
        messageCount: stats.messageCount,
        messageRank: stats.messageRank,
        vcSeconds: stats.vcSeconds,
        vcFormatted: leaderboardDb.formatVcSeconds(stats.vcSeconds),
        vcRank: stats.vcRank,
      });
    } catch (err) {
      console.error('[api] leaderboard user query failed:', err.message);
      res.status(500).json({ error: "Could not load this user's stats." });
    }
  });

  // ── Staff Moderation (read) ───────────────────────────────────────────────

  // GET /api/guild/:guildId/staff-moderation — staff roster + full case history.
  router.get('/guild/:guildId/staff-moderation', authenticate, guildCtx, (req, res) => {
    const history = loadHistory();
    const STAFF_GATE_ROLE = '1318530707341049909';

    // Build staff roster from live guild cache.
    const staffMembers = [];
    if (req.guild) {
      for (const [, member] of req.guild.members.cache) {
        if (member.user.bot) continue;
        if (!member.roles.cache.has(STAFF_GATE_ROLE)) continue;

        const record = history[member.id] ? ensureRecord(history, member.id) : null;
        staffMembers.push({
          id: member.id,
          username: member.user.username,
          displayName: member.displayName,
          avatar: member.user.displayAvatarURL({ size: 64 }),
          roles: [...member.roles.cache.keys()],
          currentCycle: record?.current ?? 0,
          timesStripped: record?.timesStripped ?? 0,
          totalCases: record?.cases?.length ?? 0,
          cases: record?.cases ?? [],
        });
      }
    }

    // Also include any users in history.json who are no longer in the guild.
    for (const [userId, rawRec] of Object.entries(history)) {
      if (staffMembers.some(s => s.id === userId)) continue;
      const rec = ensureRecord(history, userId);
      staffMembers.push({
        id: userId,
        username: `Unknown (${userId})`,
        displayName: `Unknown (${userId})`,
        avatar: null,
        roles: [],
        currentCycle: rec.current,
        timesStripped: rec.timesStripped,
        totalCases: rec.cases.length,
        cases: rec.cases,
        leftServer: true,
      });
    }

    res.json({
      botOnline: req.botOnline,
      isAdmin: req.isAdmin,
      strikeLimit: STRIKE_LIMIT,
      staff: staffMembers,
    });
  });

  // ── Staff Moderation (write — ADMIN ONLY) ─────────────────────────────────

  // POST /api/guild/:guildId/staff-mod/strike — issue a strike.
  router.post(
    '/guild/:guildId/staff-mod/strike',
    authenticate, guildCtx, requireAdmin,
    rateLimit(10_000, 5),
    (req, res) => {
      const { targetId, reason, type } = req.body;
      if (!targetId || !reason) {
        return res.status(400).json({ error: 'targetId and reason are required.' });
      }

      const data = loadHistory();
      const rec = ensureRecord(data, targetId);
      const caseId = rec.nextId++;
      rec.cases.push({
        id: caseId,
        type: type || 'dashboard-strike',
        reason,
        time: Date.now(),
        link: '',
        active: true,
        issuedBy: req.user.discordId,
        issuedVia: 'dashboard',
      });
      rec.current += 1;
      const current = rec.current;

      // Auto-strip if limit reached.
      let stripped = false;
      if (current >= STRIKE_LIMIT && req.guild) {
        const batchId = rec.nextBatchId ? rec.nextBatchId++ : 1;
        if (!rec.nextBatchId) rec.nextBatchId = 2;
        const activeCases = rec.cases.filter(c => c.active);
        for (const c of activeCases.slice(-STRIKE_LIMIT)) {
          c.active = false;
          c.batchId = batchId;
        }
        rec.timesStripped += 1;
        rec.current = 0;
        stripped = true;

        // Actually strip roles in Discord.
        const STAFF_PERK_ROLES = [
          '1549851788167880814', '1547927431166435328', '1587502823376027718',
          '1587502471528587428', '1587502718816100565', '1547107867629461534',
          '1547108038257676288', '1585298235793080522', '1550031841946238976',
          '1318530707341049909', '1318530166758047816', '1563437618530623508',
          '1550204190775705682', '1318232018080759829', '1318232019305496667',
          '1566474645979537548', '1553669689861734430',
        ];
        const member = req.guild.members.cache.get(targetId);
        if (member) {
          const removable = STAFF_PERK_ROLES.filter(r => member.roles.cache.has(r));
          if (removable.length > 0) {
            member.roles.remove(removable, `Dashboard: ${STRIKE_LIMIT}/${STRIKE_LIMIT} strikes by ${req.user.username}`)
              .catch(err => console.error('[api] role strip failed:', err.message));
          }
        }
      }

      saveHistory(data);

      auditLog(req.user.discordId, 'strike_issued', {
        targetId, caseId, reason, type, stripped, cycle: `${rec.current}/${STRIKE_LIMIT}`,
      });

      res.json({
        ok: true,
        caseId,
        current: rec.current,
        stripped,
        message: stripped
          ? `Strike issued. ${STRIKE_LIMIT}/${STRIKE_LIMIT} reached — roles stripped.`
          : `Strike ${current}/${STRIKE_LIMIT} issued.`,
      });
    }
  );

  // PATCH /api/guild/:guildId/staff-mod/case/:caseId — edit reason or soft-delete/restore.
  router.patch(
    '/guild/:guildId/staff-mod/case/:caseId',
    authenticate, guildCtx, requireAdmin,
    rateLimit(5_000, 10),
    (req, res) => {
      const { targetId, action, newReason } = req.body;
      // action: 'edit_reason' | 'remove' | 'restore'
      if (!targetId || !action) {
        return res.status(400).json({ error: 'targetId and action are required.' });
      }

      const data = loadHistory();
      const rec = data[targetId];
      if (!rec) return res.status(404).json({ error: 'No history for this user.' });

      const caseId = Number(req.params.caseId);
      const c = rec.cases?.find(x => x.id === caseId);
      if (!c) return res.status(404).json({ error: 'Case not found.' });

      const oldValue = { reason: c.reason, active: c.active };

      if (action === 'edit_reason') {
        if (!newReason) return res.status(400).json({ error: 'newReason is required for edit_reason.' });
        c.reason = newReason;
        c.editedBy = req.user.discordId;
        c.editedAt = Date.now();
      } else if (action === 'remove') {
        if (c.active) {
          c.active = false;
          c.removedBy = req.user.discordId;
          c.removedAt = Date.now();
          c.removalReason = newReason || 'Removed via dashboard';
          if (rec.current > 0) rec.current -= 1;
        }
      } else if (action === 'restore') {
        if (!c.active) {
          c.active = true;
          c.restoredBy = req.user.discordId;
          c.restoredAt = Date.now();
          delete c.removedBy;
          delete c.removedAt;
          delete c.removalReason;
          rec.current += 1;
        }
      } else {
        return res.status(400).json({ error: 'Invalid action. Use edit_reason, remove, or restore.' });
      }

      saveHistory(data);

      auditLog(req.user.discordId, `case_${action}`, {
        targetId, caseId, oldValue, newValue: { reason: c.reason, active: c.active },
      });

      res.json({ ok: true, case: c, current: rec.current });
    }
  );

  // ── Settings (write — ADMIN ONLY) ─────────────────────────────────────────

  // PATCH /api/guild/:guildId/settings — update bot config.
  router.patch(
    '/guild/:guildId/settings',
    authenticate, guildCtx, requireAdmin,
    rateLimit(10_000, 3),
    (req, res) => {
      // Placeholder — wire to your config store when ready.
      auditLog(req.user.discordId, 'settings_update', { guildId: req.params.guildId, changes: req.body });
      res.json({ ok: true, message: 'Settings update received. Bot config sync pending implementation.' });
    }
  );

  // ── Dashboard audit logs (read-only) ──────────────────────────────────────

  router.get('/guild/:guildId/dashboard-logs', authenticate, guildCtx, (req, res) => {
    let logs = [];
    try { logs = JSON.parse(fs.readFileSync(AUDIT_FILE, 'utf8')); } catch { logs = []; }
    res.json({ logs: logs.slice(-100).reverse() });
  });

  return router;
}

module.exports = { createRouter };
