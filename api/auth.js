'use strict';

// api/auth.js — Discord OAuth2 token exchange + JWT session + live RBAC.
//
// Flow:
//   1. Dashboard redirects to Discord OAuth2 authorize URL.
//   2. Discord redirects back with ?code= to /api/auth/callback.
//   3. We exchange the code for an access token, fetch the user's profile,
//      mint a signed JWT with { discordId, username, avatar }, and set it
//      as an HTTP-only cookie.
//   4. On every subsequent request, `authenticate` middleware verifies the
//      JWT. It does NOT cache roles — those are resolved live per-request
//      from the bot's guild cache in `resolveGuildContext`.
//   5. `requireAdmin` checks the live member's Administrator flag (0x8) or
//      the DEV_ID bypass.

const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || process.env.BOT_TOKEN; // fallback to bot token as HMAC key
const JWT_EXPIRY = '7d';
const COOKIE_NAME = 'ih_session';
const DISCORD_API = 'https://discord.com/api/v10';
const CLIENT_ID = process.env.CLIENT_ID;
const CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET;
const REDIRECT_URI = process.env.API_REDIRECT_URI || `${process.env.DASHBOARD_URL}/api/auth/callback`;
const DEV_ID = process.env.ADMIN_ID; // owner bypass — always admin

// ── OAuth2 helpers ──────────────────────────────────────────────────────────

function getAuthorizeUrl(state) {
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: 'code',
    scope: 'identify guilds',
    state: state || '',
  });
  return `https://discord.com/oauth2/authorize?${params}`;
}

async function exchangeCode(code) {
  const res = await fetch(`${DISCORD_API}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT_URI,
    }),
  });
  if (!res.ok) throw new Error(`Token exchange failed: ${res.status}`);
  return res.json();
}

async function fetchDiscordUser(accessToken) {
  const res = await fetch(`${DISCORD_API}/users/@me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error(`User fetch failed: ${res.status}`);
  return res.json();
}

// ── JWT helpers ─────────────────────────────────────────────────────────────

function mintToken(user) {
  return jwt.sign(
    { discordId: user.id, username: user.username, avatar: user.avatar },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRY }
  );
}

function setSessionCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

// ── Middleware ───────────────────────────────────────────────────────────────

/**
 * Authenticate: verify the JWT from the cookie. Sets req.user = { discordId,
 * username, avatar }. Does NOT resolve guild roles — that's per-route via
 * resolveGuildContext.
 */
function authenticate(req, res, next) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return res.status(401).json({ error: 'Not authenticated.' });

  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: 'Session expired. Please sign in again.' });
  }
}

/**
 * Resolve the user's live guild membership and permissions from the bot's
 * cache. Sets req.guild, req.member, req.isAdmin, req.permissions.
 * Must be used after authenticate and after :guildId is in params.
 */
function resolveGuildContext(client) {
  return async (req, res, next) => {
    const guildId = req.params.guildId;
    if (!guildId) return res.status(400).json({ error: 'Missing guildId.' });

    const guild = client.guilds.cache.get(guildId);
    if (!guild) {
      // Bot might not be in the guild or is offline.
      req.guild = null;
      req.member = null;
      req.isAdmin = req.user.discordId === DEV_ID;
      req.permissions = [];
      req.botOnline = false;
      return next();
    }

    req.botOnline = true;
    req.guild = guild;

    // Fetch the member LIVE — never trust cached roles.
    const member = await guild.members.fetch(req.user.discordId).catch(() => null);
    if (!member) {
      return res.status(403).json({ error: 'You are not a member of this server.' });
    }

    req.member = member;

    // Admin = DEV_ID bypass OR Discord Administrator flag (0x8).
    const hasAdminPerm = member.permissions.has(0x8n);
    req.isAdmin = (req.user.discordId === DEV_ID) || hasAdminPerm;

    // Collect permission flags as strings for the frontend.
    const permBits = member.permissions.serialize();
    req.permissions = Object.entries(permBits)
      .filter(([, v]) => v)
      .map(([k]) => k);

    next();
  };
}

/**
 * requireAdmin — blocks non-admins from mutating endpoints.
 * Must run AFTER resolveGuildContext.
 */
function requireAdmin(req, res, next) {
  if (req.isAdmin) return next();
  return res.status(403).json({ error: 'Admin permissions required to modify settings.' });
}

module.exports = {
  getAuthorizeUrl,
  exchangeCode,
  fetchDiscordUser,
  mintToken,
  setSessionCookie,
  authenticate,
  resolveGuildContext,
  requireAdmin,
  COOKIE_NAME,
};
