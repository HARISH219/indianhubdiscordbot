"use client";

import * as React from "react";
import { Search, MessageSquare, Mic, ChevronLeft, ChevronRight, Trophy } from "lucide-react";
import { useGuild } from "@/components/dashboard/guild-context";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn, userAvatarUrl } from "@/lib/utils";
import { liveApi, type LeaderboardEntry } from "@/lib/bot-api-live";

type LbType = "messages" | "vc";

const MATTE = "#050506";
const EMERALD = "#10B981";
const BORDER = "#1C1D22";

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function entryValue(entry: LeaderboardEntry, type: LbType): number {
  return type === "vc" ? entry.vcSeconds : entry.messageCount;
}

function entryDisplay(entry: LeaderboardEntry, type: LbType): string {
  return type === "vc" ? entry.vcFormatted : entry.messageCount.toLocaleString("en-US");
}

function progressPct(entry: LeaderboardEntry, type: LbType, topValue: number): number {
  if (topValue <= 0) return 0;
  return Math.max(3, Math.min(100, Math.round((entryValue(entry, type) / topValue) * 100)));
}

function Avatar({ entry, size }: { entry: LeaderboardEntry; size: number }) {
  const src = entry.avatar ?? userAvatarUrl(entry.userId, null);
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      className="shrink-0 rounded-full object-cover"
      style={{ width: size, height: size, border: `1px solid ${BORDER}` }}
    />
  );
}

/* ------------------------------------------------------------------ */
/*  Podium                                                             */
/* ------------------------------------------------------------------ */

function PodiumCard({
  entry,
  type,
  place,
}: {
  entry: LeaderboardEntry;
  type: LbType;
  place: 1 | 2 | 3;
}) {
  const accent = place === 1 ? EMERALD : "#3F4350";
  return (
    <Card
      className={cn(
        "relative flex flex-col items-center gap-2 border px-4 pb-5 pt-6 text-center",
        place === 1 ? "order-2 sm:scale-[1.06]" : place === 2 ? "order-1" : "order-3"
      )}
      style={{ background: MATTE, borderColor: place === 1 ? EMERALD + "55" : BORDER }}
    >
      <span
        className="absolute left-1/2 top-2 -translate-x-1/2 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums"
        style={{ color: place === 1 ? "#000" : "#E7E9EE", background: accent }}
      >
        #{place}
      </span>
      <Avatar entry={entry} size={place === 1 ? 64 : 52} />
      <p className="max-w-[140px] truncate text-sm font-semibold text-[#F4F5F7]">{entry.username}</p>
      <p className="font-display text-lg font-bold tabular-nums" style={{ color: EMERALD }}>
        {entryDisplay(entry, type)}
      </p>
      <p className="text-[10px] uppercase tracking-[0.14em] text-[#5B606E]">
        {type === "vc" ? "voice time" : "messages"}
      </p>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/*  Table row                                                          */
/* ------------------------------------------------------------------ */

function LeaderboardRow({
  entry,
  type,
  topValue,
}: {
  entry: LeaderboardEntry;
  type: LbType;
  topValue: number;
}) {
  const pct = progressPct(entry, type, topValue);
  return (
    <div
      className="grid grid-cols-[2.5rem_1fr_7rem] items-center gap-3 border-t px-3 py-2.5 sm:grid-cols-[2.5rem_1fr_9rem]"
      style={{ borderColor: BORDER }}
    >
      <span className="text-center text-sm font-semibold tabular-nums text-[#8890A4]">#{entry.rank}</span>
      <div className="flex min-w-0 items-center gap-2.5">
        <Avatar entry={entry} size={28} />
        <span className="truncate text-sm text-[#E7E9EE]">{entry.username}</span>
      </div>
      <div className="flex flex-col items-end gap-1">
        <span className="text-sm font-semibold tabular-nums text-[#F4F5F7]">{entryDisplay(entry, type)}</span>
        <div className="h-1 w-full overflow-hidden rounded-full" style={{ background: BORDER }}>
          <div className="h-full rounded-full" style={{ width: `${pct}%`, background: EMERALD }} />
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */

const PAGE_LIMIT = 25;
const SEARCH_LIMIT = 100; // search scans the top 100 by the active metric, not the whole guild

export default function LeaderboardPage() {
  const guild = useGuild();

  const [type, setType] = React.useState<LbType>("messages");
  const [page, setPage] = React.useState(1);
  const [searchInput, setSearchInput] = React.useState("");
  const [search, setSearch] = React.useState("");

  const [rows, setRows] = React.useState<LeaderboardEntry[]>([]);
  const [total, setTotal] = React.useState(0);
  const [totalPages, setTotalPages] = React.useState(1);
  const [topValue, setTopValue] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  // Debounce the search box — one fetch per pause in typing, not per keystroke.
  React.useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Switching tabs resets pagination and any in-flight page number.
  React.useEffect(() => {
    setPage(1);
  }, [type]);

  // Rank #1's raw value, independent of whatever page is showing — the
  // progress bars need this even when the current view starts at rank 26+.
  React.useEffect(() => {
    let cancelled = false;
    liveApi
      .leaderboard(guild.id, type, 1, 1)
      .then((d) => {
        if (cancelled) return;
        setTopValue(d.rows[0] ? entryValue(d.rows[0], type) : 0);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [guild.id, type]);

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const effectivePage = search ? 1 : page;
    const effectiveLimit = search ? SEARCH_LIMIT : PAGE_LIMIT;
    liveApi
      .leaderboard(guild.id, type, effectivePage, effectiveLimit)
      .then((d) => {
        if (cancelled) return;
        setRows(d.rows);
        setTotal(d.total);
        setTotalPages(d.totalPages);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "Could not load the leaderboard.");
        setRows([]);
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [guild.id, type, page, search]);

  const filteredRows = search
    ? rows.filter((r) => r.username.toLowerCase().includes(search.toLowerCase()))
    : rows;

  const showPodium = !search && page === 1 && !loading && filteredRows.length >= 3;
  const podium = showPodium ? filteredRows.slice(0, 3) : [];
  const tableRows = showPodium ? filteredRows.slice(3) : filteredRows;

  return (
    <div className="pb-24 md:pb-0">
      <section className="mb-6 border-b pb-6" style={{ borderColor: BORDER }}>
        <div className="flex flex-wrap items-center gap-2">
          <Trophy className="size-4" style={{ color: EMERALD }} />
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#8890A4]">Leaderboard</p>
        </div>
        <h1 className="mt-3 font-display text-2xl font-bold tracking-tight text-[#F4F5F7] sm:text-3xl">
          Who's actually here
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-[#8890A4]">
          All-time message and voice-time totals for {guild.name}.
        </p>
      </section>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {/* Segmented toggle */}
        <div className="inline-flex rounded-lg border p-1" style={{ background: MATTE, borderColor: BORDER }}>
          {(
            [
              { key: "messages" as const, label: "Messages", icon: MessageSquare },
              { key: "vc" as const, label: "Voice Time", icon: Mic },
            ]
          ).map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setType(key)}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors"
              )}
              style={
                type === key
                  ? { background: EMERALD, color: "#000" }
                  : { color: "#8890A4" }
              }
            >
              <Icon className="size-3.5" /> {label}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-[#5B606E]" />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search members…"
            className="h-9 pl-8 text-xs"
            style={{ background: MATTE, borderColor: BORDER }}
          />
        </div>
      </div>
      {search && (
        <p className="mt-2 text-[10px] text-[#5B606E]">
          Searching the top {SEARCH_LIMIT} by {type === "vc" ? "voice time" : "messages"}.
        </p>
      )}

      {error && (
        <Card className="mt-5 border px-4 py-3 text-sm" style={{ background: MATTE, borderColor: "#F43F5E55", color: "#F87171" }}>
          {error}
        </Card>
      )}

      {/* Podium */}
      {loading ? (
        <div className="mt-6 grid grid-cols-3 gap-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-44 rounded-xl" style={{ background: BORDER }} />
          ))}
        </div>
      ) : (
        showPodium && (
          <div className="mt-6 grid grid-cols-3 items-end gap-3 sm:gap-4">
            {podium[1] && <PodiumCard entry={podium[1]} type={type} place={2} />}
            {podium[0] && <PodiumCard entry={podium[0]} type={type} place={1} />}
            {podium[2] && <PodiumCard entry={podium[2]} type={type} place={3} />}
          </div>
        )
      )}

      {/* Table */}
      <Card className="mt-6 overflow-hidden border" style={{ background: MATTE, borderColor: BORDER }}>
        <div
          className="grid grid-cols-[2.5rem_1fr_7rem] gap-3 px-3 py-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#5B606E] sm:grid-cols-[2.5rem_1fr_9rem]"
        >
          <span className="text-center">Rank</span>
          <span>Member</span>
          <span className="text-right">{type === "vc" ? "Time in VC" : "Messages Sent"}</span>
        </div>

        {loading ? (
          Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="border-t px-3 py-3" style={{ borderColor: BORDER }}>
              <Skeleton className="h-6 w-full" style={{ background: BORDER }} />
            </div>
          ))
        ) : tableRows.length === 0 ? (
          <div className="px-3 py-10 text-center text-sm text-[#5B606E]">
            {search ? `No members matching "${search}".` : "No activity recorded yet."}
          </div>
        ) : (
          tableRows.map((entry) => <LeaderboardRow key={entry.userId} entry={entry} type={type} topValue={topValue} />)
        )}
      </Card>

      {/* Pagination — disabled while a search is narrowing the result set */}
      {!search && totalPages > 1 && (
        <div className="mt-4 flex items-center justify-between text-xs text-[#8890A4]">
          <span>
            Page {page} of {totalPages} · {total.toLocaleString("en-US")} ranked members
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="flex items-center gap-1 rounded-md border px-2.5 py-1.5 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40"
              style={{ borderColor: BORDER, background: MATTE }}
            >
              <ChevronLeft className="size-3.5" /> Prev
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="flex items-center gap-1 rounded-md border px-2.5 py-1.5 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40"
              style={{ borderColor: BORDER, background: MATTE }}
            >
              Next <ChevronRight className="size-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
