"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { BookOpenText, ExternalLink, LifeBuoy, Lock, X } from "lucide-react";
import { Logo } from "@/components/logo";
import { ModuleIcon } from "./module-icon";
import { useGuild } from "./guild-context";
import { MODULES, SIDEBAR_GROUPS } from "@/lib/modules";
import { planMeets } from "@/lib/plans";
import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";

export function MobileNav({ open, onClose }: { open: boolean; onClose: () => void }) {
  const guild = useGuild();
  const pathname = usePathname();
  const base = `/dashboard/${guild.id}`;

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 md:hidden">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="absolute inset-0 bg-black/75"
            onClick={onClose}
          />
          <motion.div
            initial={{ x: "-100%" }}
            animate={{ x: 0 }}
            exit={{ x: "-100%" }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            className="absolute left-0 top-0 flex h-full w-72 flex-col border-r border-border bg-secondary"
          >
            <div className="flex h-16 items-center justify-between border-b border-border px-4">
              <Link href={base} aria-label={`${BRAND.shortName} dashboard home`} onClick={onClose}>
                <Logo size="sm" />
              </Link>
              <button type="button" onClick={onClose} className="rounded-lg p-2 text-frost hover:bg-muted" aria-label="Close menu">
                <X className="size-5" />
              </button>
            </div>

            <Link href="/servers" onClick={onClose} className="mx-3 mt-3 rounded-[10px] border border-border bg-muted p-3">
              <p className="truncate text-sm font-semibold text-snow">{guild.name}</p>
              <p className="mt-1 text-[10px] text-muted-foreground">Change server workspace</p>
            </Link>

            <nav className="no-scrollbar flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Dashboard modules">
              {SIDEBAR_GROUPS.map((group) => {
                const items = MODULES.filter((module) => group.categories.includes(module.category) && !module.hidden);
                if (items.length === 0) return null;
                return (
                  <div key={group.label}>
                    <p className="mb-1.5 px-2 text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">{group.label}</p>
                    <div className="space-y-0.5">
                      {items.map((module) => {
                        const active = module.href === "" ? pathname === base : pathname.startsWith(base + module.href);
                        const locked = !planMeets(guild.tier, module.minPlan);
                        return (
                          <Link
                            key={module.key}
                            href={base + module.href}
                            onClick={onClose}
                            className={cn(
                              "flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm",
                              active ? "bg-success/[0.08] font-medium text-snow" : "text-frost hover:bg-muted"
                            )}
                          >
                            <ModuleIcon name={module.icon} className="size-4" />
                            <span className="flex-1">{module.name}</span>
                            {locked && <Lock className="size-3 text-muted-foreground/60" />}
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </nav>

            <div className="border-t border-border p-3">
              <Link href={BRAND.commandsUrl} onClick={onClose} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-frost hover:bg-muted">
                <BookOpenText className="size-4" /> Command Reference
              </Link>
              <a href={BRAND.supportUrl} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-frost hover:bg-muted">
                <LifeBuoy className="size-4" /> Support <ExternalLink className="ml-auto size-3" />
              </a>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
