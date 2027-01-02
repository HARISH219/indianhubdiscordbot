"use client";

import * as React from "react";
import { useGuild } from "./guild-context";
import { liveApi, type GuildContext, ApiError } from "@/lib/bot-api-live";

interface RbacState {
  /** True when the user has Administrator or is the DEV_ID. */
  isAdmin: boolean;
  /** True while the initial context fetch is in progress. */
  loading: boolean;
  /** Non-null if the live API is unreachable (dashboard still works in demo). */
  error: string | null;
  /** True when the bot process is online and reachable. */
  botApiOnline: boolean;
  /** The user's live Discord permissions in this guild. */
  permissions: string[];
  /** The user's roles in this guild. */
  roles: string[];
}

const RbacContext = React.createContext<RbacState>({
  isAdmin: false,
  loading: true,
  error: null,
  botApiOnline: false,
  permissions: [],
  roles: [],
});

export function useRbac() {
  return React.useContext(RbacContext);
}

/**
 * Fetches live RBAC context from the bot API on mount. Falls back to
 * demo-mode defaults if the API is unreachable (dashboard stays usable
 * in read-only mode with demo data).
 */
export function RbacProvider({ children }: { children: React.ReactNode }) {
  const guild = useGuild();
  const [state, setState] = React.useState<RbacState>({
    isAdmin: false,
    loading: true,
    error: null,
    botApiOnline: false,
    permissions: [],
    roles: [],
  });

  React.useEffect(() => {
    let cancelled = false;

    async function fetchContext() {
      try {
        const ctx = await liveApi.guildContext(guild.id);
        if (cancelled) return;
        setState({
          isAdmin: ctx.isAdmin,
          loading: false,
          error: null,
          botApiOnline: ctx.botOnline,
          permissions: ctx.permissions,
          roles: ctx.user.roles,
        });
      } catch (err) {
        if (cancelled) return;
        // API unreachable — fall back to demo mode (read-only).
        const msg = err instanceof ApiError ? err.message : "Bot API unreachable";
        setState({
          isAdmin: false,
          loading: false,
          error: msg,
          botApiOnline: false,
          permissions: [],
          roles: [],
        });
      }
    }

    fetchContext();
    return () => { cancelled = true; };
  }, [guild.id]);

  return <RbacContext.Provider value={state}>{children}</RbacContext.Provider>;
}

/**
 * Read-only banner shown at the top of every dashboard page when the user
 * lacks admin permissions.
 */
export function ReadOnlyBanner() {
  const { isAdmin, loading } = useRbac();
  if (loading || isAdmin) return null;

  return (
    <div className="mb-4 rounded-lg border border-[#232632] bg-[#13151B] px-4 py-2.5 text-center text-xs text-[#94A3B8]">
      <span className="mr-1.5 inline-block size-1.5 rounded-full bg-[#F59E0B]" />
      Read-only mode — Administrator permissions are required to change settings.
    </div>
  );
}
