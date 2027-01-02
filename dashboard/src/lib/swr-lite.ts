"use client";

import * as React from "react";

/**
 * Minimal stale-while-revalidate cache, dependency-free.
 *
 * Why not pull in TanStack Query / SWR: the dashboard fetches a handful of
 * per-guild JSON endpoints, not a large data-fetching surface — a ~90-line
 * hook covers the actual requirement (instant render from cache, background
 * revalidation, in-flight de-dup, stale-request cancellation, hover
 * prefetch) without adding a dependency for it.
 *
 * Cache lives in module scope, so it survives remounts within the same
 * client session (switching tabs, navigating back) but resets on a full
 * page reload — which is the right lifetime for "don't re-fetch what we
 * just fetched," not a replacement for server-side caching.
 */

interface Entry<T> {
  data: T;
  at: number;
}

const cache = new Map<string, Entry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();

function isFresh(key: string, staleTime: number): boolean {
  const entry = cache.get(key);
  return Boolean(entry && Date.now() - entry.at < staleTime);
}

/**
 * Fetch and cache a key if it's missing or stale, reusing an in-flight
 * request for the same key instead of firing a duplicate. Swallows errors —
 * callers that actually render the data use `useSwrLite`, which surfaces
 * them; this is for fire-and-forget prefetch (e.g. onMouseEnter).
 */
export async function prefetch<T>(
  key: string,
  fetcher: (signal: AbortSignal) => Promise<T>,
  staleTime = 60_000
): Promise<void> {
  if (isFresh(key, staleTime) || inflight.has(key)) return;
  const controller = new AbortController();
  const run = fetcher(controller.signal)
    .then((data) => {
      cache.set(key, { data, at: Date.now() });
      return data;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, run);
  await run.catch(() => {});
}

export function getCached<T>(key: string): T | undefined {
  return cache.get(key)?.data as T | undefined;
}

/**
 * Render cached data for `key` immediately (if any) while revalidating in
 * the background. A key switch (e.g. guildId change) that has its own fresh
 * cache entry also renders instantly — that's what makes "revisit a server
 * you already opened this session" flicker-free. A key with no cache yet
 * shows `loading: true` rather than silently reusing a *different* key's
 * data — showing another guild's numbers mislabeled as the one just opened
 * would be a correctness bug, not a UX nicety.
 */
export function useSwrLite<T>(
  key: string | null,
  fetcher: (signal: AbortSignal) => Promise<T>,
  { staleTime = 60_000 }: { staleTime?: number } = {}
) {
  const [data, setData] = React.useState<T | undefined>(() => (key ? getCached<T>(key) : undefined));
  const [loading, setLoading] = React.useState(() => Boolean(key) && !getCached<T>(key ?? ""));
  const [error, setError] = React.useState<Error | null>(null);
  const fetcherRef = React.useRef(fetcher);
  fetcherRef.current = fetcher;

  const load = React.useCallback(
    (activeKey: string, force: boolean, signal: AbortSignal) => {
      const entry = cache.get(activeKey) as Entry<T> | undefined;
      const fresh = entry && Date.now() - entry.at < staleTime;
      if (entry) setData(entry.data); // show stale data immediately if present
      if (fresh && !force) {
        setLoading(false);
        return;
      }
      setLoading(!entry); // only show a spinner when there's nothing to show yet

      let run = inflight.get(activeKey) as Promise<T> | undefined;
      if (!run || force) {
        run = fetcherRef.current(signal)
          .then((result) => {
            cache.set(activeKey, { data: result, at: Date.now() });
            return result;
          })
          .finally(() => inflight.delete(activeKey));
        inflight.set(activeKey, run);
      }

      run
        .then((result) => {
          if (signal.aborted) return;
          setData(result);
          setError(null);
        })
        .catch((err) => {
          if (signal.aborted || err?.name === "AbortError") return;
          setError(err instanceof Error ? err : new Error(String(err)));
        })
        .finally(() => {
          if (!signal.aborted) setLoading(false);
        });
    },
    [staleTime]
  );

  React.useEffect(() => {
    if (!key) {
      setData(undefined);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    load(key, false, controller.signal);
    // Cancel the in-flight request for this key if it changes again before
    // finishing — an older, slower response must never overwrite a newer one.
    return () => controller.abort();
  }, [key, load]);

  const refresh = React.useCallback(() => {
    if (!key) return;
    const controller = new AbortController();
    load(key, true, controller.signal);
  }, [key, load]);

  return { data, loading, error, refresh };
}
