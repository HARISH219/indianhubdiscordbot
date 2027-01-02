'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DATA_DIR } = require('./config');

const DB_FILE = path.join(DATA_DIR, 'tagrole.json');

function defaultDb() {
  return { version: 1, guilds: {} };
}

/**
 * Small JSON store with atomic writes and a serialized write queue.
 * Designed for a single bot process.
 */
class Store {
  constructor(file = DB_FILE) {
    this.file = file;
    this.dir = path.dirname(file);
    fs.mkdirSync(this.dir, { recursive: true });
    this.data = this.load();
    this._writeChain = Promise.resolve();
  }

  load() {
    try {
      if (fs.existsSync(this.file)) {
        const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Database root must be an object.');
        }
        return {
          version: 1,
          guilds: parsed.guilds && typeof parsed.guilds === 'object' && !Array.isArray(parsed.guilds)
            ? parsed.guilds
            : {},
        };
      }
    } catch (err) {
      const backup = `${this.file}.broken-${Date.now()}`;
      try {
        fs.copyFileSync(this.file, backup);
      } catch {
        // Ignore backup errors.
      }
      console.error(`[store] Could not read database. Backup: ${backup} (${err.message})`);
    }
    return defaultDb();
  }

  getGuild(guildId) {
    return this.data.guilds[guildId] ?? null;
  }

  listGuilds() {
    return Object.values(this.data.guilds);
  }

  setGuild(guildId, config) {
    this.data.guilds[guildId] = config;
    this.queueSave();
    return config;
  }

  updateGuild(guildId, updater) {
    const config = this.data.guilds[guildId];
    if (!config) return null;
    updater(config);
    this.queueSave();
    return config;
  }

  deleteGuild(guildId) {
    if (!this.data.guilds[guildId]) return false;
    delete this.data.guilds[guildId];
    this.queueSave();
    return true;
  }

  queueSave() {
    const payload = JSON.stringify(this.data, null, 2);
    this._writeChain = this._writeChain
      .catch(() => {})
      .then(async () => {
        const temp = `${this.file}.tmp`;
        await fs.promises.writeFile(temp, payload, 'utf8');
        await fs.promises.rename(temp, this.file);
      })
      .catch((err) => {
        console.error('[store] Save failed:', err.message);
      });
    return this._writeChain;
  }

  /** Wait for every write queued so far (including queued saves). */
  async flush() {
    let chain;
    do {
      chain = this._writeChain;
      await chain.catch(() => {});
    } while (chain !== this._writeChain);
  }
}

module.exports = { Store, DB_FILE, defaultDb };
