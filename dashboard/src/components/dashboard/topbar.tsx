"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession, signOut } from "next-auth/react";
import {
  Bell,
  BookOpenText,
  ChevronRight,
  CreditCard,
  ExternalLink,
  LifeBuoy,
  LogOut,
  Menu,
  User,
} from "lucide-react";
import { useGuild } from "./guild-context";
import { MODULES } from "@/lib/modules";
import { BRAND } from "@/lib/brand";
import { userAvatarUrl } from "@/lib/utils";
import { Dialog } from "@/components/ui/dialog";

function useBreadcrumb() {
  const guild = useGuild();
  const pathname = usePathname();
  const base = `/dashboard/${guild.id}`;
  const rest = pathname.replace(base, "");
  const module = MODULES.find((item) => item.href !== "" && rest.startsWith(item.href));
  return module?.name ?? "Overview";
}

export function Topbar({ onMobileMenu }: { onMobileMenu: () => void }) {
  const guild = useGuild();
  const { data: session } = useSession();
  const crumb = useBreadcrumb();
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [notifOpen, setNotifOpen] = React.useState(false);

  const user = session?.user;
  const avatar = user ? userAvatarUrl(user.discordId, user.avatar, "0", 64) : undefined;

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-border bg-secondary/90 px-4 backdrop-blur-md md:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onMobileMenu}
          className="rounded-lg p-2 text-frost hover:bg-muted md:hidden"
          aria-label="Open menu"
        >
          <Menu className="size-5" />
        </button>
        <nav className="flex min-w-0 items-center gap-1.5 text-sm" aria-label="Breadcrumb">
          <Link href="/servers" className="shrink-0 text-muted-foreground hover:text-snow">Servers</Link>
          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/50" />
          <span className="hidden max-w-[160px] truncate text-muted-foreground sm:inline">{guild.name}</span>
          <ChevronRight className="hidden size-3.5 shrink-0 text-muted-foreground/50 sm:inline" />
          <span className="truncate font-semibold text-snow">{crumb}</span>
        </nav>
      </div>

      <div className="flex shrink-0 items-center gap-1 sm:gap-2">
        <Link
          href={BRAND.commandsUrl}
          className="hidden items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-snow xl:flex"
        >
          <BookOpenText className="size-4" /> Commands
        </Link>
        <a
          href={BRAND.supportUrl}
          target="_blank"
          rel="noreferrer"
          className="hidden items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-snow lg:flex"
        >
          <LifeBuoy className="size-4" /> Support <ExternalLink className="size-3" />
        </a>

        <button
          type="button"
          onClick={() => setNotifOpen(true)}
          className="relative rounded-lg p-2 text-frost hover:bg-muted"
          aria-label="Notifications"
        >
          <Bell className="size-5" />
          <span className="absolute right-1.5 top-1.5 size-2 rounded-full border-2 border-secondary bg-success" />
        </button>

        <button
          type="button"
          onClick={() => setMenuOpen((current) => !current)}
          className="flex items-center gap-2 rounded-[10px] border border-border bg-muted py-1 pl-1 pr-2.5 hover:border-borderHover"
          aria-expanded={menuOpen}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={avatar} alt="" className="size-7 rounded-lg" />
          <span className="hidden max-w-[120px] truncate text-sm font-medium text-snow sm:inline">
            {user?.globalName ?? user?.username}
          </span>
        </button>

        {menuOpen && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
            <div className="absolute right-2 top-14 z-50 w-56 max-w-[calc(100vw-1rem)] rounded-xl border border-border bg-popover p-1.5 sm:right-4">
              <div className="border-b border-border px-3 py-2">
                <p className="truncate text-xs font-semibold text-snow">{user?.globalName ?? user?.username}</p>
                <p className="truncate text-[10px] text-muted-foreground">@{user?.username}</p>
              </div>
              <Link href="/profile" onClick={() => setMenuOpen(false)} className="mt-1 flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-frost hover:bg-muted">
                <User className="size-4" /> Profile
              </Link>
              <Link href={`/dashboard/${guild.id}/billing`} onClick={() => setMenuOpen(false)} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-frost hover:bg-muted">
                <CreditCard className="size-4" /> Billing
              </Link>
              <a href={BRAND.supportUrl} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-frost hover:bg-muted">
                <LifeBuoy className="size-4" /> Support <ExternalLink className="ml-auto size-3" />
              </a>
              <button onClick={() => signOut({ callbackUrl: "/" })} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-destructive hover:bg-destructive/10">
                <LogOut className="size-4" /> Sign out
              </button>
            </div>
          </>
        )}
      </div>

      <Dialog open={notifOpen} onClose={() => setNotifOpen(false)} title="Notifications" description="Workspace updates and operating tips.">
        <div className="space-y-2">
          {[
            { title: `Welcome to ${BRAND.name}`, description: "Your workspace is ready. Use the navigation to review and configure modules." },
            { title: "Quick reference", description: "Open Command Reference any time to check syntax, permissions, and examples." },
          ].map((notification) => (
            <div key={notification.title} className="rounded-[10px] border border-border bg-muted p-3">
              <p className="text-sm font-semibold text-snow">{notification.title}</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">{notification.description}</p>
            </div>
          ))}
        </div>
      </Dialog>
    </header>
  );
}
