import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/authz";
import { HAS_TURSO, getGuildStats, getActivityToday, seedGuildStats } from "@/lib/turso";

/**
 * GET /api/dashboard/:guildId/overview
 *
 * Same-origin replacement for the bot's Express /guild/:guildId/overview —
 * reads straight out of Turso instead of the bot's own API, so it works
 * without the VPS needing a TLS reverse-proxy in front of it and without the
 * cross-origin ih_session cookie surviving a third-party request.
 *
 * Turso not configured (HAS_TURSO false) or the bot hasn't written a row for
 * this guild yet -> { live: false }. The page falls back to the existing
 * formula-derived numbers and shows the "estimated figures" badge, same as
 * it already does when the bot's API was unreachable.
 */
export async function GET(req: NextRequest, { params }: { params: { guildId: string } }) {
  try {
    await requirePermission(params.guildId, "overview", "view");
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: (e as { status?: number }).status ?? 403 });
  }

  if (!HAS_TURSO) {
    return NextResponse.json({ live: false, reason: "Turso not configured" });
  }

  try {
    const [stats, activity] = await Promise.all([
      getGuildStats(params.guildId),
      getActivityToday(params.guildId),
    ]);

    // No row yet — the bot hasn't pushed to this guild (or Turso is brand
    // new). Seed a starting row from what the client already knows so the
    // NEXT load has something real instead of nothing; this request still
    // reports live:false so the page shows the honest fallback this once.
    const memberCountHint = Number(req.nextUrl.searchParams.get("memberCount") ?? 0);
    if (!stats && memberCountHint > 0) {
      await seedGuildStats(params.guildId, memberCountHint).catch(() => {});
    }

    if (!stats) {
      return NextResponse.json({ live: false, reason: "No data written yet" });
    }

    const hourly = Array.from({ length: 24 }, (_, i) => ({
      hour: `${String(i).padStart(2, "0")}:00`,
      messages: activity.hourlyMessages[i],
      voice: activity.hourlyVoice[i],
    }));

    const pct = (today: number, yesterday: number | null): number | null => {
      if (yesterday === null) return null;
      if (yesterday === 0) return today > 0 ? 100 : 0;
      return Math.round(((today - yesterday) / yesterday) * 100);
    };

    return NextResponse.json({
      live: true,
      memberCount: stats.memberCount,
      onlineCount: stats.onlineCount,
      updatedAt: stats.updatedAt,
      messagesToday: activity.messages,
      commandsToday: activity.commands,
      messagesTrendPct: pct(activity.messages, activity.yesterdayMessages),
      commandsTrendPct: pct(activity.commands, activity.yesterdayCommands),
      hourly,
    });
  } catch (e) {
    console.error("[api] overview (turso) failed:", (e as Error).message);
    return NextResponse.json({ live: false, reason: "Turso query failed" });
  }
}
