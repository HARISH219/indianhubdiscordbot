"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useGuild } from "./guild-context";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

export function PageHeader({
  title,
  description,
  icon,
  actions,
  breadcrumb = true,
  enabled,
  onEnabledChange,
  enableLabel = "Enabled",
}: {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  breadcrumb?: boolean;
  enabled?: boolean;
  onEnabledChange?: (value: boolean) => void;
  enableLabel?: string;
}) {
  return (
    <div className="mb-6 border-b border-border pb-5">
      {breadcrumb && <Breadcrumb title={title} />}
      <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-start gap-3">
          {icon && (
            <div className="grid size-10 shrink-0 place-items-center rounded-[10px] border border-white/10 bg-white/[0.04] text-foreground">
              {icon}
            </div>
          )}
          <div>
            <h1 className="text-xl font-bold tracking-tight text-snow sm:text-2xl">{title}</h1>
            {description && <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">{description}</p>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {actions}
          {enabled !== undefined && onEnabledChange && (
            <EnablePill enabled={enabled} onChange={onEnabledChange} label={enableLabel} />
          )}
        </div>
      </div>
    </div>
  );
}

export function Breadcrumb({ title, items }: { title?: string; items?: { label: string; href?: string }[] }) {
  const guild = useGuild();
  const trail = items ?? [
    { label: "Dashboard", href: `/dashboard/${guild.id}` },
    ...(title ? [{ label: title }] : []),
  ];
  return (
    <nav className="flex items-center gap-1.5 text-xs text-muted-foreground" aria-label="Breadcrumb">
      {trail.map((item, index) => (
        <React.Fragment key={`${item.label}-${index}`}>
          {index > 0 && <ChevronRight className="size-3 text-muted-foreground/50" />}
          {item.href ? (
            <Link href={item.href} className="transition-colors hover:text-frost">{item.label}</Link>
          ) : (
            <span className="text-frost">{item.label}</span>
          )}
        </React.Fragment>
      ))}
    </nav>
  );
}

export function EnablePill({
  enabled,
  onChange,
  label = "Enabled",
}: {
  enabled: boolean;
  onChange: (value: boolean) => void;
  label?: string;
}) {
  return (
    <div className={cn("flex items-center gap-2 rounded-[10px] border px-3 py-2", enabled ? "border-success/30 bg-success/10" : "border-border bg-card")}>
      <span className={cn("text-xs font-semibold", enabled ? "text-success" : "text-muted-foreground")}>
        {enabled ? label : "Disabled"}
      </span>
      <Switch checked={enabled} onCheckedChange={onChange} />
    </div>
  );
}
