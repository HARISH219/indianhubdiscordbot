"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeftRight,
  ArrowRight,
  BookOpenText,
  ChevronLeft,
  ExternalLink,
  LifeBuoy,
  Lock,
} from "lucide-react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { ModuleIcon } from "./module-icon";
import { useGuild, useCan } from "./guild-context";
import { MODULES, SIDEBAR_GROUPS, type DashboardModule } from "@/lib/modules";
import { planMeets, PLANS } from "@/lib/plans";
import { BRAND } from "@/lib/brand";
import { cn, guildIconUrl } from "@/lib/utils";

export function Sidebar({
  collapsed,
  onToggle,
}: {
  collapsed: boolean;
  onToggle: () => void;
}) {
  const guild = useGuild();
  const can = useCan();
  const pathname = usePathname();
  const base = `/dashboard/${guild.id}`;
  const guildIcon = guildIconUrl(guild.id, guild.icon, 64);

  const isActive = (module: DashboardModule) => {
    const href = base + module.href;
    if (module.href === "") return pathname === base;
    return pathname.startsWith(href);
  };

  return (
    <aside
      className={cn(
        "sticky top-0 z-20 hidden h-screen shrink-0 flex-col border-r border-border bg-secondary/95 backdrop-blur-md transition-[width] duration-200 md:flex",
        collapsed ? "w-[72px]" : "w-64"
      )}
    >
      <div className="flex h-16 items-center justify-between border-b border-border px-4">
        <Link href={base} aria-label={`${BRAND.shortName} dashboard home`} className="rounded-lg">
          {collapsed ? <Logo size="sm" showText={false} /> : <Logo size="sm" />}
        </Link>
        <button
          type="button"
          onClick={onToggle}
          className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-snow"
          aria-label="Toggle sidebar"
        >
          <ChevronLeft className={cn("size-4 transition-transform duration-200", collapsed && "rotate-180")} />
        </button>
      </div>

      <Link
        href="/servers"
        className={cn(
          "mx-3 my-3 flex items-center gap-2.5 rounded-[10px] border border-border bg-muted p-2.5 transition-colors hover:border-borderHover",
          collapsed && "justify-center"
        )}
      >
        {guildIcon ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={guildIcon} alt="" className="size-8 shrink-0 rounded-lg object-cover" />
        ) : (
          <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-xs font-bold text-primary-foreground">
            {guild.name.slice(0, 2).toUpperCase()}
          </div>
        )}
        {!collapsed && (
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-snow">{guild.name}</p>
            <p className="mt-0.5 flex items-center gap-1 text-[10px] text-muted-foreground">
              <ArrowLeftRight className="size-3" /> Switch server
            </p>
          </div>
        )}
      </Link>

      {/* Bot Status pill — directly below the server switcher, per spec. */}
      <div
        className={cn(
          "mx-3 mb-3 flex items-center gap-2 rounded-[10px] border border-border bg-muted px-2.5 py-2",
          collapsed && "justify-center px-0"
        )}
        title={guild.botOnline ? "Bot online" : "Bot offline"}
      >
        <span className={cn("size-1.5 shrink-0 rounded-full", guild.botOnline ? "bg-success" : "bg-destructive")} />
        {!collapsed && (
          <span className={cn("text-xs font-semibold", guild.botOnline ? "text-success" : "text-destructive")}>
            Bot {guild.botOnline ? "online" : "offline"}
          </span>
        )}
      </div>

      <nav className="no-scrollbar flex-1 space-y-5 overflow-y-auto px-3 pb-3" aria-label="Dashboard modules">
        {SIDEBAR_GROUPS.map((group) => {
          const items = MODULES.filter((module) => group.categories.includes(module.category) && !module.hidden);
          if (items.length === 0) return null;
          return (
            <div key={group.label}>
              {!collapsed && (
                <p className="mb-1.5 px-2 text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                  {group.label}
                </p>
              )}
              <div className="space-y-0.5">
                {items.map((module) => {
                  const locked = !planMeets(guild.tier, module.minPlan);
                  const noAccess = !can(module.key, "view") && module.key !== "billing";
                  const restricted = locked || noAccess;
                  const active = isActive(module);

                  return (
                    <Link
                      key={module.key}
                      href={base + module.href}
                      title={
                        restricted
                          ? locked
                            ? `${module.name} — upgrade to unlock`
                            : `${module.name} — limited access`
                          : collapsed
                            ? module.name
                            : undefined
                      }
                      className={cn(
                        "relative flex min-h-9 items-center gap-3 rounded-lg px-2.5 py-2 text-sm transition-colors",
                        active
                          ? "bg-success/[0.08] font-medium text-snow"
                          : restricted
                            ? "text-muted-foreground/60 hover:bg-muted hover:text-frost"
                            : "text-frost hover:bg-muted hover:text-snow",
                        collapsed && "justify-center"
                      )}
                    >
                      {active && <span className="absolute inset-y-2 left-0 w-0.5 rounded-r bg-success" aria-hidden />}
                      <ModuleIcon name={module.icon} className="size-4 shrink-0" />
                      {!collapsed && <span className="flex-1 truncate">{module.name}</span>}
                      {!collapsed && restricted && <Lock className="size-3 text-muted-foreground/60" />}
                    </Link>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="border-t border-border p-3">
        {/* Current Plan widget — sits above Command Reference & Support, per spec. */}
        {!collapsed ? (
          <div className="mb-2 rounded-[10px] border border-border bg-muted p-2.5">
            <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Current plan</p>
            <p className="mt-0.5 text-sm font-semibold text-snow">{PLANS[guild.tier].name}</p>
            <Button asChild size="sm" className="mt-2 w-full">
              <Link href={`${base}/billing`}>Manage plan <ArrowRight className="size-3.5" /></Link>
            </Button>
          </div>
        ) : (
          <Link
            href={`${base}/billing`}
            title={`Current plan: ${PLANS[guild.tier].name} — Manage plan`}
            className="mb-2 flex items-center justify-center rounded-[10px] border border-border bg-muted p-2.5 text-muted-foreground hover:text-snow"
          >
            <ArrowRight className="size-4" />
          </Link>
        )}

        <div className={cn("space-y-1", collapsed && "flex flex-col items-center")}>
          <Link
            href={BRAND.commandsUrl}
            title="Command Reference"
            className={cn(
              "flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-muted-foreground hover:bg-muted hover:text-snow",
              collapsed && "justify-center"
            )}
          >
            <BookOpenText className="size-4" /> {!collapsed && <span>Command Reference</span>}
          </Link>
          <a
            href={BRAND.supportUrl}
            target="_blank"
            rel="noreferrer"
            title="Support"
            className={cn(
              "flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-muted-foreground hover:bg-muted hover:text-snow",
              collapsed && "justify-center"
            )}
          >
            <LifeBuoy className="size-4" /> {!collapsed && <><span className="flex-1">Support</span><ExternalLink className="size-3" /></>}
          </a>
        </div>
      </div>
    </aside>
  );
}
