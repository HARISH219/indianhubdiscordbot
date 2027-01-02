'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const jsFiles = [];

function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'data'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.isFile() && entry.name.endsWith('.js')) jsFiles.push(full);
  }
}

for (const dir of ['src', 'scripts', 'test']) walk(path.join(root, dir));

let failed = false;

for (const file of jsFiles) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) {
    failed = true;
    console.error(`✖ Syntax error: ${path.relative(root, file)}`);
    console.error(result.stderr);
  }
}

let commands;
try {
  commands = require('../src/commands');
} catch (err) {
  failed = true;
  console.error('✖ Command definition failed to load:', err);
}

if (commands) {
  try {
    const payload = commands.buildSlashCommandJSON();
    if (payload.name !== 'tagrole') {
      failed = true;
      console.error(`✖ Unexpected command name: ${payload.name}`);
    }
    if (!payload.description || payload.description.length > 100) {
      failed = true;
      console.error('✖ Top-level command description is missing or too long.');
    }

    const subcommands = payload.options || [];
    if (subcommands.length < 1 || subcommands.length > 25) {
      failed = true;
      console.error(`✖ Invalid subcommand count: ${subcommands.length}`);
    }

    const seenSubcommands = new Set();
    for (const sub of subcommands) {
      if (sub.type !== 1) {
        failed = true;
        console.error(`✖ Top-level option "${sub.name}" is not a subcommand.`);
      }
      if (seenSubcommands.has(sub.name)) {
        failed = true;
        console.error(`✖ Duplicate subcommand: ${sub.name}`);
      }
      seenSubcommands.add(sub.name);
      if (!sub.description || sub.description.length > 100) {
        failed = true;
        console.error(`✖ Bad description on subcommand "${sub.name}" (${String(sub.description || '').length})`);
      }

      let optionalSeen = false;
      const seenOptions = new Set();
      for (const option of sub.options || []) {
        if (seenOptions.has(option.name)) {
          failed = true;
          console.error(`✖ Duplicate option "${option.name}" on ${sub.name}`);
        }
        seenOptions.add(option.name);
        if (!option.description || option.description.length > 100) {
          failed = true;
          console.error(`✖ Bad description on ${sub.name}.${option.name} (${String(option.description || '').length})`);
        }
        if (option.required) {
          if (optionalSeen) {
            failed = true;
            console.error(`✖ Required option "${option.name}" appears after an optional option on ${sub.name}`);
          }
        } else {
          optionalSeen = true;
        }
      }
    }

    console.log(`🏷️  Checked ${jsFiles.length} JS files.`);
    console.log(`🏷️  /${payload.name} with ${subcommands.length} subcommands: ${subcommands.map((s) => s.name).join(', ')}`);
  } catch (err) {
    failed = true;
    console.error('✖ Command JSON validation failed:', err);
  }
}

if (failed) process.exit(1);
console.log('✅ All TagRole checks passed.');
