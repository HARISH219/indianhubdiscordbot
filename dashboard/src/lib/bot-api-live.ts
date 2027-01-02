/**
 * Live Bot API client for the Indian Hub dashboard.
 *
 * Calls the Express API running inside the bot process. The base URL comes
 * from NEXT_PUBLIC_BOT_API_URL (set in Vercel env vars) or falls back to
 * the bot's VPS. Credentials (HTTP-only cookie) are sent automatically.
 *
 * Every response includes { isAdmin, botOnline } so the frontend can
 * enforce read-only mode without a separate context call.
 */

const BOT_API_BASE =
  typeof window !== "undefined"
    ? (process.env.NEXT_PUBLIC_BOT_API_URL ?? "")
    : "";

interface FetchOptions extends RequestInit {
  json?: unknown;
}

async function apiFetch<T = unknown>(
  path: string,
  opts: FetchOptions = {}
): Promise<T> {
  const { json, ...rest } = opts;
  const res = await fetch(`${BOT_API_BASE}/api${path}`, {
    ...rest,
    credentials: "include",
    headers: {
      ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(rest.headers ?? {}),
    },
    ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new ApiError(res.status, body.error ?? "Request failed");
  }

  return res.json() as Promise<T>;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

// ── Typed endpoints ─────────────────────────────────────────────────────────

export interface GuildContext {
  botOnline: boolean;
  isAdmin: boolean;
  permissions: string[];
  guild: {
    id: string;
    name: string;
    icon: string | null;
    memberCount: number;
    ownerId: string;
  } | null;
  user: {
    discordId: string;
    username: string;
    avatar: string | null;
    roles: string[];
  };
}

export interface OverviewData {
  botOnline: boolean;
  memberCount: number;
  onlineCount: number;
  voiceCount: number;
  messagesToday: number;
  commandsToday: number;
  /** Percent change vs. yesterday. Null until the tracker has seen a day roll over. */
  messagesTrendPct: number | null;
  commandsTrendPct: number | null;
  hourly: { hour: string; messages: number; voice: number; commands: number }[];
  isAdmin: boolean;
}

export interface StaffMember {
  id: string;
  username: string;
  displayName: string;
  avatar: string | null;
  roles: string[];
  currentCycle: number;
  timesStripped: number;
  totalCases: number;
  cases: StaffCase[];
  leftServer?: boolean;
}

export interface StaffCase {
  id: number;
  type: string;
  reason: string;
  time: number;
  link: string;
  active: boolean;
  batchId?: number;
  issuedBy?: string;
  issuedVia?: string;
  removedBy?: string;
  removedAt?: number;
  removalReason?: string;
  editedBy?: string;
  editedAt?: number;
  restoredBy?: string;
  restoredAt?: number;
}

export interface StaffModData {
  botOnline: boolean;
  isAdmin: boolean;
  strikeLimit: number;
  staff: StaffMember[];
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  username: string;
  avatar: string | null;
  messageCount: number;
  vcSeconds: number;
  vcFormatted: string;
}

export interface LeaderboardPage {
  rows: LeaderboardEntry[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface UserLeaderboardStats {
  userId: string;
  username: string;
  avatar: string | null;
  messageCount: number;
  messageRank: number;
  vcSeconds: number;
  vcFormatted: string;
  vcRank: number;
}

export const liveApi = {
  /** Fetch the authenticated user's context for a specific guild. */
  guildContext: (guildId: string) =>
    apiFetch<GuildContext>(`/guild/${guildId}/context`),

  /** Fetch live overview KPIs and hourly chart data. */
  overview: (guildId: string) =>
    apiFetch<OverviewData>(`/guild/${guildId}/overview`),

  /** Fetch staff moderation roster and full case history. */
  staffModeration: (guildId: string) =>
    apiFetch<StaffModData>(`/guild/${guildId}/staff-moderation`),

  /** Ranked, paginated message or voice-time leaderboard. Server-cached 60s. */
  leaderboard: (guildId: string, type: "messages" | "vc", page = 1, limit = 25) =>
    apiFetch<LeaderboardPage>(
      `/guild/${guildId}/leaderboard?type=${type}&page=${page}&limit=${limit}`
    ),

  /** One member's exact rank + totals on both leaderboards. */
  leaderboardUser: (guildId: string, userId: string) =>
    apiFetch<UserLeaderboardStats>(`/guild/${guildId}/leaderboard/user/${userId}`),

  /** [ADMIN] Issue a strike against a staff member. */
  issueStrike: (guildId: string, body: { targetId: string; reason: string; type?: string }) =>
    apiFetch<{ ok: boolean; caseId: number; current: number; stripped: boolean; message: string }>(
      `/guild/${guildId}/staff-mod/strike`,
      { method: "POST", json: body }
    ),

  /** [ADMIN] Edit a case reason or soft-delete/restore a strike. */
  editCase: (
    guildId: string,
    caseId: number,
    body: { targetId: string; action: "edit_reason" | "remove" | "restore"; newReason?: string }
  ) =>
    apiFetch<{ ok: boolean; case: StaffCase; current: number }>(
      `/guild/${guildId}/staff-mod/case/${caseId}`,
      { method: "PATCH", json: body }
    ),

  /** [ADMIN] Update bot settings. */
  updateSettings: (guildId: string, changes: Record<string, unknown>) =>
    apiFetch<{ ok: boolean; message: string }>(
      `/guild/${guildId}/settings`,
      { method: "PATCH", json: changes }
    ),

  /** Fetch dashboard audit logs. */
  dashboardLogs: (guildId: string) =>
    apiFetch<{ logs: { who: string; action: string; detail: unknown; at: number }[] }>(
      `/guild/${guildId}/dashboard-logs`
    ),

  /** Health check. */
  health: () => apiFetch<{ ok: boolean; botOnline: boolean; guilds: number; uptime: number }>("/health"),
};
