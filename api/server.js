'use strict';

// api/server.js — Express HTTP server for the dashboard API.
//
// Called from bot.js once the Discord client is ready:
//   const { startApiServer } = require('./api/server');
//   startApiServer(client);
//
// The server shares the same process as the bot, giving it direct access
// to the live guild cache, history.json, and the Discord.js client for
// permission resolution. No database needed — the bot IS the database.

const express = require('express');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const { createRouter } = require('./routes');

function startApiServer(client) {
  const app = express();
  const PORT = parseInt(process.env.API_PORT, 10) || 4000;
  const DASHBOARD_URL = process.env.DASHBOARD_URL || 'https://testingdashboard-two.vercel.app';

  // ── Middleware ───────────────────────────────────────────────────────────

  app.use(cors({
    origin: [
      DASHBOARD_URL,
      'http://localhost:3000', // local dev
    ],
    credentials: true,
  }));

  app.use(cookieParser());
  app.use(express.json({ limit: '16kb' }));

  // Request logging (brief).
  app.use((req, _res, next) => {
    if (req.path !== '/api/health') {
      console.log(`[api] ${req.method} ${req.path}`);
    }
    next();
  });

  // ── Health ──────────────────────────────────────────────────────────────

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      botOnline: client.isReady(),
      guilds: client.guilds.cache.size,
      uptime: Math.floor(client.uptime / 1000),
      timestamp: Date.now(),
    });
  });

  // ── Routes ──────────────────────────────────────────────────────────────

  app.use('/api', createRouter(client));

  // ── 404 ─────────────────────────────────────────────────────────────────

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  // ── Error handler ───────────────────────────────────────────────────────

  app.use((err, _req, res, _next) => {
    console.error('[api] Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  // ── Start ───────────────────────────────────────────────────────────────

  app.listen(PORT, () => {
    console.log(`[api] Dashboard API listening on port ${PORT}`);
    console.log(`[api] CORS origin: ${DASHBOARD_URL}`);
  });

  return app;
}

module.exports = { startApiServer };
