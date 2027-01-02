# 🏷️ TagRole

A standalone Discord bot that automatically gives a role to members who wear your server's official **Server Tag**, and removes it again when they stop wearing it.

> ### ⚠️ Important: bio / vanity links cannot be read by bots
> Discord does **not** expose a user's profile bio ("About Me") or vanity URL text to bots — not through the gateway, not through the REST API, and not through OAuth2. There is no API endpoint for it.
>
> TagRole therefore uses Discord's official **Server Tag** (the `primary_guild` field on a user), which is the only "tag on my profile" that a bot can actually verify. A tag / vanity URL typed into a bio cannot be detected automatically. Using a self-bot (logging in as a user account) to scrape profiles violates Discord's Terms of Service and is intentionally not done here.
>
> If you specifically need "vanity in bio", the honest solution is a staff-review workflow (the member opens a request, a moderator checks their profile and clicks Approve). That is not built in; see [Optional follow-up](#optional-follow-up-bio--vanity-via-staff-review).

---

## What TagRole does

- **Real-time detection** when a member turns your Server Tag on or off.
- **Auto-remove** the role when the tag is hidden or replaced (can be turned off per server).
- **Re-applies** the role if someone removes it manually while still wearing the tag.
- **Catch-up scans** after setup/enable, on bot startup, on a per-server schedule, and on demand.
- **Logging** of individual role changes and scan summaries to a channel of your choice.
- **`/tagrole status`** with health checks, cached snapshot, stats, and quick buttons.
- **`/tagrole check [user]`** to refresh a member from Discord, sync their role, and explain what their profile shows.

It does this with only the `Guilds` and `GuildMembers` gateway intents. No Message Content intent is needed.

---

## Requirements

| Requirement | Why |
| --- | --- |
| Node.js **18.17+** (tested on Node 22) | Runs the bot |
| A **new** Discord application/bot for TagRole | Do not reuse the PinkDesk token: slash commands are registered per application, and deploying `/tagrole` with PinkDesk's token would overwrite PinkDesk's commands |
| **Server Members Intent** enabled in the Developer Portal | Needed to request the full member list and receive member updates |
| Bot permission **Manage Roles** | To add/remove the tag role |
| Bot's highest role **above** the tag role | Discord's role hierarchy rule |
| **Server Tag perk** unlocked on your server | Official Server Tags require **3 Server Boosts** allocated to the Server Tags perk (separate from Boost Levels) |

### Unlocking the Server Tag (server owner/admin)

1. On the Discord **desktop app**, open your server and go to the **Server Boosts** tab (top-left, admins only).
2. Make sure **3 Boosts are available** (not already counting toward a Boost Level).
3. Hover over **Server Tags** and click **Enable Perk**.
4. Go to **Server Settings → Server Tag** and choose the tag text (up to 4 characters), badge, and color.
5. Members turn the tag on in **User Settings → Profiles → Server Tags** (or Edit Profile on mobile).

Per Discord's docs: if the tag is changed later, members have to re-apply it; if fewer than 3 Boosts stay allocated to the perk, Discord disables it and removes the tag from everyone's profile.

---

## Quick start (Windows)

1. **Create the bot application** — see [Developer Portal setup](#developer-portal-setup) below and copy your **Application ID** and **Bot Token**.
2. Open `tagrole-bot\` and double-click **`start.bat`**.
   - The first run creates `.env` from `.env.example`, opens it in Notepad, and waits. Paste your `DISCORD_TOKEN` and `CLIENT_ID`, save, close Notepad, then run `start.bat` again.
   - Later runs simply start the bot.
3. **Invite the bot** using the link in [Invite the bot](#invite-the-bot).
4. In your server, run:

   ```
   /tagrole setup role:@Tag Wearer log_channel:#tag-logs
   ```

5. Ask a member to enable your Server Tag in their profile. TagRole gives them the role and logs it.

> **PowerShell note:** if `npm` fails with *"npm.ps1 cannot be loaded because running scripts is disabled on this system"*, either use `start.bat` (it runs under `cmd`), run the commands from **Command Prompt**, or use `npm.cmd install` / `npm.cmd start` instead of `npm`.

### Manual start (any OS)

```bash
cd tagrole-bot
npm install
cp .env.example .env      # Windows: copy .env.example .env
# edit .env and fill in DISCORD_TOKEN and CLIENT_ID
npm start
```

---

## Developer Portal setup

Go to <https://discord.com/developers/applications> → **New Application** → name it (for example, `TagRole`).

1. **General Information** → copy **Application ID**. This is `CLIENT_ID` in `.env`.
2. **Bot** → **Reset Token** → copy the token. This is `DISCORD_TOKEN` in `.env`. Never share or commit it; reset it immediately if it leaks.
3. **Bot** → **Privileged Gateway Intents** → enable **Server Members Intent** → **Save Changes**.
   - **Message Content Intent** is *not* required.
4. **Installation** (or **OAuth2 → URL Generator**) → scopes `bot` and `applications.commands`, permissions **Manage Roles**, **View Channel**, **Send Messages**, **Embed Links** — or just use the link below.
5. In your server: **Server Settings → Roles** → drag the bot's role **above** the role you want to hand out.

### Invite the bot

Replace `YOUR_CLIENT_ID` with your Application ID:

```
https://discord.com/oauth2/authorize?client_id=YOUR_CLIENT_ID&permissions=268454912&integration_type=0&scope=bot+applications.commands
```

`268454912` is the sum of Manage Roles, View Channel, Send Messages, and Embed Links. The bot also shows this link (with its own ID filled in) in `/tagrole help`.

---

## Configuration (`.env`)

Copy `.env.example` to `.env` inside `tagrole-bot/` and fill it in:

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `DISCORD_TOKEN` | Yes | — | Bot token from the Developer Portal |
| `CLIENT_ID` | Yes | — | Application ID from the Developer Portal |
| `GUILD_ID` | No | empty | Register `/tagrole` instantly in **one** server while testing. Leave empty to register globally (can take up to an hour to appear). |
| `AUTO_DEPLOY` | No | `true` | Register slash commands automatically when the bot starts |
| `DATA_DIR` | No | `./data` | Folder for the JSON database, relative to `tagrole-bot/` |
| `SCAN_ON_START` | No | `true` | Run a catch-up scan for every enabled server when the bot starts |
| `SCAN_INTERVAL_MINUTES` | No | `30` | Default periodic scan interval for newly configured servers. `0` disables periodic scans. Each server can override it in `/tagrole setup`. |

The bot reads **only** `tagrole-bot/.env`; it does not use the PinkDesk `.env` in the project root.

---

## Commands

All responses are ephemeral (only visible to the person who ran the command). **Manage Server** is required unless noted.

| Command | Permission | What it does |
| --- | --- | --- |
| `/tagrole setup role:<role> [log_channel] [remove_when_missing] [scan_interval]` | Manage Server | Saves the tag role and options, then runs an immediate catch-up scan. Omitted options keep their current values (`remove_when_missing` defaults to on; `scan_interval` defaults to `SCAN_INTERVAL_MINUTES`). |
| `/tagrole logs [channel]` | Manage Server | Sets the log channel, or turns logging off when no channel is given |
| `/tagrole status` | Manage Server | Settings, health checks, cached snapshot, last scan, totals, plus **Scan now** and **Check my tag** buttons |
| `/tagrole check [user]` | Everyone for self; Manage Server to check others | Refreshes the member from Discord, syncs their role, and explains what their profile shows |
| `/tagrole scan` | Manage Server | Scans every member now and syncs roles |
| `/tagrole enable` | Manage Server | Resumes automatic role changes and runs a catch-up scan |
| `/tagrole disable` | Manage Server | Pauses automatic role changes and scans **without removing any roles** |
| `/tagrole reset` | Manage Server | Asks for confirmation, then clears the server's TagRole settings (roles already given are left alone) |
| `/tagrole help` | Everyone | Setup steps, command list, requirements, limitations, and the invite link |

Notes:

- `scan_interval` must be `0` (off) or a whole number between `5` and `1440` minutes. Discord limits how often a bot may request the full member list.
- Changing the tag role in `/tagrole setup` does not remove the previous role from members who already have it; the confirmation embed reminds you.
- `@everyone` and integration/booster-managed roles cannot be used as the tag role.

---

## How detection works

Discord exposes a user's Server Tag through `user.primary_guild`:

| Field | Meaning |
| --- | --- |
| `identity_guild_id` | The server whose tag the user selected |
| `identity_enabled` | `true` while the tag is displayed; `false` if the user hid it; `null` if Discord cleared it |
| `tag` | The 1–4 character tag text |
| `badge` | Badge hash |

A member counts as **wearing this server's tag** only when `identity_guild_id` is this server's ID **and** `identity_enabled === true`.

### Real-time events

- **`userUpdate`** — Discord sends `GUILD_MEMBER_UPDATE` when `primary_guild` changes; discord.js turns that into a `userUpdate` event. TagRole syncs the member's role. In large servers where a member isn't cached, TagRole fetches that one member from REST instead of waiting for a scan.
- **`guildMemberUpdate`** — whenever a member is updated (for example someone manually strips the role), TagRole re-checks them, so the tag role is re-applied while the tag is still worn. This also catches updates that carry a fresh user object.
- **`guildMemberAdd`** — TagRole fetches the joining member fresh so a tag they already wear is rewarded right away.

### Sync rules

| Member state | Role state | Result (with auto-remove **on**) | Result (with auto-remove **off**) |
| --- | --- | --- | --- |
| Wearing the tag | Missing role | **Add** | **Add** |
| Wearing the tag | Has role | Nothing | Nothing |
| Not wearing the tag | Has role | **Remove** | Nothing |
| Not wearing the tag | Missing role | Nothing | Nothing |

Bots are never touched. Work for the same member is serialized through a per-member queue, so an event, a scan, and a manual check can never race each other into adding or removing the role twice.

---

## Scans and Discord rate limits

Scans run:

- right after `/tagrole setup` and `/tagrole enable` (waits for a running scan, then scans fresh with the new settings),
- on startup for each enabled server (`SCAN_ON_START=true`, a few seconds after ready, staggered across servers),
- on the per-server schedule (`SCAN_INTERVAL_MINUTES` default, overridable in setup),
- on demand via `/tagrole scan`, the **Scan now** button, and `/tagrole check`.

How scans stay within Discord's limits:

- The full member list is requested through the gateway (`guild.members.fetch({ time: 300_000 })`), which requires the **Server Members Intent**.
- Discord allows **one full-member request per server per bot every 30 seconds**. TagRole waits up to 30.5 seconds before a request when the previous one was recent (so a manual scan right after setup may pause briefly before starting).
- If Discord still answers with a gateway rate limit, TagRole honors `retry_after` and retries up to 3 attempts.
- Only one scan runs per server at a time. Concurrent requests share the running scan; `setup` and `enable` wait for it and then start a fresh one.
- Scans only make REST calls for members whose role actually needs to change.

---

## Data storage

Settings are stored in `tagrole-bot/data/tagrole.json` (or `DATA_DIR`), keyed by server ID:

```json
{
  "version": 1,
  "guilds": {
    "123456789012345678": {
      "enabled": true,
      "roleId": "234567890123456789",
      "logChannelId": "345678901234567890",
      "removeWhenMissing": true,
      "scanIntervalMinutes": 30,
      "createdAt": 0,
      "updatedAt": 0,
      "stats": { "totalAdded": 0, "totalRemoved": 0, "totalScans": 0 }
    }
  }
}
```

- Writes are serialized and atomic (write to a temp file, then rename), so a crash mid-save cannot leave a half-written file.
- If the file is unreadable, it is backed up as `tagrole.json.broken-<timestamp>` and the bot starts with an empty database.
- Deleting the file resets every server's TagRole settings; roles in Discord are never touched.
- The store is designed for a **single bot process** per data file.

---

## Limitations and honest notes

- **Bio / vanity text is not readable by bots.** See the note at the top. TagRole verifies Discord's official **Server Tag** only.
- **Server Tag perk required.** Without 3 Boosts allocated to Server Tags on your server, nobody can wear your tag and no role will be assigned.
- **Hidden or replaced tags count as not wearing.** If a member hides the tag (`identity_enabled=false`) or switches to another server's tag, the role is removed when auto-remove is on.
- **Changing your server's tag** requires members to re-apply it; until they do, TagRole sees them as not wearing it.
- **Boost perk disabled** → Discord strips the tag from everyone's profile → with auto-remove on, TagRole will remove the role at the next sync/scan.
- **One tag role per server.** Switching roles leaves the old role on members; remove it manually if needed.
- **`disable`** pauses automatic changes and scheduled scans, but does not remove roles. `/tagrole check` reports "disabled" and `/tagrole scan` refuses to run until you enable again.
- **Role hierarchy.** The bot needs Manage Roles and its highest role must sit above the tag role; `/tagrole status` health checks this for you.
- **Large servers.** Discord only caches members it has sent to the bot; uncached members are fetched individually when a profile update arrives, and periodic scans cover everything else.
- **Global commands** (no `GUILD_ID`) can take up to an hour to appear the first time. Set `GUILD_ID` for instant registration while testing.
- **No slash-command prefix or message commands.** Everything lives under `/tagrole`.

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `npm` blocked by PowerShell execution policy | Use `start.bat`, Command Prompt, or `npm.cmd install` / `npm.cmd start` |
| Login fails with *Used disallowed intents* | Enable **Server Members Intent** in the Developer Portal → Bot |
| `/tagrole` doesn't appear | Check `GUILD_ID` is the right server, restart the bot (or run `npm run deploy`), and allow up to an hour for global commands |
| Discord denied the role update (Missing Permissions) | Give the bot **Manage Roles** and move the bot's role above the tag role |
| "Configured role is above the bot's highest role" in `/tagrole status` | Reorder roles in Server Settings → Roles |
| "That role is managed by an integration or booster status" | Pick a normal, non-managed role |
| Setup works but nobody gets the role | Confirm the server has the Server Tag perk enabled and the member is actually displaying your tag; use `/tagrole check user:@member` |
| Manual scan right after setup seems to pause | Normal: Discord's 30-second full-member request limit; the bot waits and continues |
| "Could not fetch the member list from Discord" | Usually a temporary rate limit or missing Server Members Intent; wait a minute and retry `/tagrole scan` |
| `npm run deploy` asks for missing token/ID | Fill in `DISCORD_TOKEN` and `CLIENT_ID` in `tagrole-bot/.env` |

---

## Testing and development

```bash
npm test          # syntax/command checks + 21 unit tests (node:test)
npm run check     # syntax + slash command JSON validation only
npm run deploy    # register /tagrole manually using .env
npm run dev       # start with node --watch
```

Tests use fake Discord objects and a temp directory; they never connect to Discord.

---

## Project layout

```
tagrole-bot/
├─ src/
│  ├─ index.js         entry point: client, events, error responses, shutdown
│  ├─ config.js        loads .env and exposes settings/colors
│  ├─ commands.js      /tagrole slash command definition + handlers
│  ├─ interactions.js  button handlers (Scan now, Check my tag, Reset confirm/cancel)
│  ├─ service.js       sync, check, scan, logging, scheduler, event handlers
│  ├─ tag.js           pure Server Tag detection and role-decision helpers
│  ├─ store.js         JSON store with atomic writes
│  ├─ ui.js            embeds and components
│  ├─ theme.js         embed colors/helpers
│  ├─ errors.js        UserError
│  └─ deploy.js        slash command registration
├─ scripts/check.js    syntax + command definition checks
├─ test/               node:test unit tests
├─ data/               created at runtime (gitignored)
├─ .env.example
├─ start.bat           Windows launcher
├─ package.json
└─ README.md
```

---

## Optional follow-up: bio / vanity via staff review

Because Discord gives bots no way to read profile bios, the only ToS-compliant way to reward "vanity in bio" is human verification. A follow-up could add:

- `/tagrole request` — a member submits a request; the bot posts a review card in a staff channel.
- **Approve / Deny** buttons restricted to Manage Server (or a reviewer role).
- On approval the bot assigns the tag role with the same queue/logging; on deny nothing changes.
- Optional periodic re-review reminders or a "role expires unless re-verified" flow.

That was not implemented because it is a different feature (manual review, not automatic detection). Say the word if you want it added.
