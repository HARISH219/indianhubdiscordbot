import { env } from "./env";
import { canManageGuild } from "./utils";

const DISCORD_API = "https://discord.com/api/v10";

export interface DiscordGuild {
  id: string;
  name: string;
  icon: string | null;
  owner: boolean;
  permissions: string;
  approximate_member_count?: number;
  approximate_presence_count?: number;
}

export interface DiscordUser {
  id: string;
  username: string;
  global_name: string | null;
  avatar: string | null;
  email?: string;
}

async function discordFetch<T>(
  path: string,
  init: RequestInit & { token?: string; bot?: boolean } = {}
): Promise<T> {
  const { token, bot, ...rest } = init;
  const auth = bot
    ? `Bot ${env.DISCORD_BOT_TOKEN}`
    : token
      ? `Bearer ${token}`
      : undefined;
  // A hanging Discord API call must not hang the dashboard request behind it
  // — but the fallback for `/users/@me/guilds` is "show zero servers," not a
  // harmless cached value, so the timeout here has to be generous enough to
  // survive Discord's real latency instead of racing it. `with_counts=true`
  // in particular is documented to run slower than a plain guild list; 3s
  // was cutting that off early and silently emptying the whole server list
  // for any account Discord took a bit longer to answer for. 8s is still a
  // hard ceiling (never "hangs forever"), just not a tripwire on the one
  // request everything else on this page depends on.
  const res = await fetch(`${DISCORD_API}${path}`, {
    ...rest,
    headers: {
      "Content-Type": "application/json",
      ...(auth ? { Authorization: auth } : {}),
      ...(rest.headers ?? {}),
    },
    cache: "no-store",
    signal: rest.signal ?? AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Discord API ${res.status} on ${path}: ${body.slice(0, 200)}`);
  }
  return res.json() as Promise<T>;
}

/** Guilds the OAuth user is a member of (with permissions and member counts). */
export async function getUserGuilds(accessToken: string): Promise<DiscordGuild[]> {
  return discordFetch<DiscordGuild[]>("/users/@me/guilds?with_counts=true", {
    token: accessToken,
  });
}

/**
 * IDs of every guild the bot is currently in — a single API call, cached
 * briefly so the server selector stays fast and we don't hit rate limits.
 * This is what makes the "bot installed" badge work without a database.
 */
let botGuildCache: { ids: Set<string>; at: number } | null = null;
const BOT_GUILD_TTL_MS = 30_000;

export async function getBotGuildIds(): Promise<Set<string>> {
  if (!env.DISCORD_BOT_TOKEN) return new Set();
  if (botGuildCache && Date.now() - botGuildCache.at < BOT_GUILD_TTL_MS) {
    return botGuildCache.ids;
  }
  try {
    // `/users/@me/guilds` paginates by ID: each page must be requested with
    // `after=<highest id seen so far>`, and the results are ordered by id
    // ascending. Sorting the batch before taking the cursor guarantees we
    // advance correctly even if Discord returns a page unordered.
    const ids = new Set<string>();
    let after = "0";
    for (let page = 0; page < 100; page++) {
      const batch = await discordFetch<{ id: string }[]>(
        `/users/@me/guilds?limit=200&after=${after}`,
        { bot: true }
      );
      if (batch.length === 0) break;
      for (const g of batch) ids.add(g.id);
      if (batch.length < 200) break;
      // Highest snowflake by numeric value becomes the next cursor.
      after = batch.reduce((max, g) => (BigInt(g.id) > BigInt(max) ? g.id : max), after);
    }
    botGuildCache = { ids, at: Date.now() };
    return ids;
  } catch {
    // Bot token missing/invalid — fall back to "unknown" rather than breaking.
    return botGuildCache?.ids ?? new Set();
  }
}

/**
 * Definitive per-guild membership check. Used to resolve "bot installed" for
 * the specific guilds a user manages, independent of the paginated global
 * list. Each guild is checked once and cached; a 404 means the bot is not in
 * that guild, anything else is treated as unknown (not installed).
 */
const guildMembershipCache = new Map<string, { present: boolean; at: number }>();

export async function botIsInGuilds(guildIds: string[]): Promise<Set<string>> {
  const present = new Set<string>();
  if (!env.DISCORD_BOT_TOKEN) return present;

  await Promise.all(
    guildIds.map(async (id) => {
      const cached = guildMembershipCache.get(id);
      if (cached && Date.now() - cached.at < BOT_GUILD_TTL_MS) {
        if (cached.present) present.add(id);
        return;
      }
      try {
        // Succeeds only if the bot is a member of the guild.
        await discordFetch(`/guilds/${id}`, { bot: true });
        guildMembershipCache.set(id, { present: true, at: Date.now() });
        present.add(id);
      } catch {
        guildMembershipCache.set(id, { present: false, at: Date.now() });
      }
    })
  );

  return present;
}

/** Guilds the user can manage (ADMIN or MANAGE_GUILD). Validated server-side. */
export async function getManageableGuilds(accessToken: string): Promise<DiscordGuild[]> {
  const guilds = await getUserGuilds(accessToken);
  return guilds.filter((g) => g.owner || canManageGuild(g.permissions));
}

/** Whether the Snowy bot is a member of a guild (requires bot token). */
export async function isBotInGuild(guildId: string): Promise<boolean> {
  if (!env.DISCORD_BOT_TOKEN) return false;
  try {
    await discordFetch(`/guilds/${guildId}?with_counts=false`, { bot: true });
    return true;
  } catch {
    return false;
  }
}

/** Full guild info (requires bot to be present). */
export async function getGuildWithCounts(guildId: string) {
  return discordFetch<any>(`/guilds/${guildId}?with_counts=true`, { bot: true });
}

/** Channels of a guild (requires bot). */
export async function getGuildChannels(guildId: string) {
  return discordFetch<any[]>(`/guilds/${guildId}/channels`, { bot: true });
}

/** Roles of a guild (requires bot). */
export async function getGuildRoles(guildId: string) {
  return discordFetch<any[]>(`/guilds/${guildId}/roles`, { bot: true });
}

export interface DiscordMember {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

/**
 * Resolve a short list of member IDs to username/avatar (requires bot).
 * One request per ID — Discord has no batch-by-ID member endpoint — but
 * this only ever runs on the analytics page's top-5 leaderboard, never on
 * a full roster, so it stays well under rate limits. A member who left the
 * guild (404) degrades to a plain "Unknown (id)" row instead of failing
 * the whole leaderboard.
 */
export async function getGuildMembers(guildId: string, userIds: string[]): Promise<Map<string, DiscordMember>> {
  const out = new Map<string, DiscordMember>();
  if (!env.DISCORD_BOT_TOKEN || userIds.length === 0) return out;

  await Promise.all(
    userIds.map(async (userId) => {
      try {
        const member = await discordFetch<{ user: DiscordUser; nick: string | null }>(
          `/guilds/${guildId}/members/${userId}`,
          { bot: true }
        );
        const avatarHash = member.user.avatar;
        out.set(userId, {
          userId,
          username: member.user.username,
          displayName: member.nick ?? member.user.global_name ?? member.user.username,
          avatarUrl: avatarHash
            ? `https://cdn.discordapp.com/avatars/${userId}/${avatarHash}.png?size=64`
            : null,
        });
      } catch {
        // Left the guild or bot lacks access — leave unresolved, caller
        // renders a plain fallback instead of dropping the row entirely.
      }
    })
  );

  return out;
}
