"use client";

import * as React from "react";
import {
  ShieldCheck,
  Ban,
  VolumeX,
  Volume2,
  UserMinus,
  AlertTriangle,
  Lock,
  Timer,
  Gavel,
  Clock3,
} from "lucide-react";
import { ModuleGate } from "@/components/dashboard/module-gate";
import { PageHeader } from "@/components/dashboard/page-header";
import { useGuild } from "@/components/dashboard/guild-context";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { timeAgo } from "@/lib/utils";
import { DEMO_MOD_ACTIONS } from "@/lib/demo";

type ActionType = "warn" | "mute" | "unmute" | "vcmute" | "vcunmute" | "kick" | "ban";

const ACTIONS: {
  type: ActionType;
  label: string;
  icon: React.ReactNode;
  variant: "secondary" | "destructive";
  danger: boolean;
  timed?: boolean;
  desc: string;
}[] = [
  { type: "warn", label: "Warn", icon: <AlertTriangle className="size-4" />, variant: "secondary", danger: false, desc: "Record and deliver a staff warning." },
  { type: "mute", label: "Timeout", icon: <Timer className="size-4" />, variant: "secondary", danger: false, timed: true, desc: "Temporarily block text and interaction access." },
  { type: "unmute", label: "Clear timeout", icon: <Clock3 className="size-4" />, variant: "secondary", danger: false, desc: "Remove an active Discord timeout." },
  { type: "vcmute", label: "VC mute", icon: <VolumeX className="size-4" />, variant: "secondary", danger: false, timed: true, desc: "Server-mute a member in voice with an expiry." },
  { type: "vcunmute", label: "VC unmute", icon: <Volume2 className="size-4" />, variant: "secondary", danger: false, desc: "Lift a server voice mute early." },
  { type: "kick", label: "Kick", icon: <UserMinus className="size-4" />, variant: "destructive", danger: true, desc: "Remove a member; they may rejoin with an invite." },
  { type: "ban", label: "Ban", icon: <Ban className="size-4" />, variant: "destructive", danger: true, desc: "Ban a member from the server." },
];

function ModerationInner() {
  const guild = useGuild();
  const { toast } = useToast();
  const [selected, setSelected] = React.useState<ActionType>("warn");
  const [targetId, setTargetId] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [duration, setDuration] = React.useState(600);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [actions, setActions] = React.useState(DEMO_MOD_ACTIONS as any[]);

  React.useEffect(() => {
    fetch(`/api/dashboard/${guild.id}/moderation`)
      .then((response) => response.json())
      .then((data) => {
        if (data.demo) {
          setActions(DEMO_MOD_ACTIONS as any[]);
        } else if (Array.isArray(data.actions)) {
          setActions(data.actions);
        }
      })
      .catch(() => {});
  }, [guild.id]);

  const current = ACTIONS.find((a) => a.type === selected)!;

  const execute = async () => {
    setLoading(true);
    try {
      const r = await fetch(`/api/dashboard/${guild.id}/moderation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: selected,
          targetId,
          reason: reason || undefined,
          duration: current.timed ? duration : undefined,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error ?? "Failed");
      toast({
        variant: d.status === "FAILED" ? "error" : d.pending ? "info" : "success",
        title: `${current.label} ${d.pending ? "queued" : "executed"}`,
        description: d.message,
      });
      setActions((previous) => [
        {
          id: d.actionId ?? Math.random().toString(),
          type: selected,
          targetTag: targetId,
          moderatorId: "You",
          reason,
          duration: current.timed ? duration : null,
          status: d.status ?? (d.pending ? "PENDING" : "EXECUTED"),
          createdAt: new Date(),
        },
        ...previous,
      ]);
      setTargetId("");
      setReason("");
    } catch (e) {
      toast({ variant: "error", title: "Action failed", description: (e as Error).message });
    } finally {
      setLoading(false);
      setConfirmOpen(false);
    }
  };

  const submit = () => {
    if (!targetId) { toast({ variant: "warning", title: "Enter a user ID" }); return; }
    if (current.danger) setConfirmOpen(true);
    else execute();
  };

  return (
    <div>
      <PageHeader
        title="Moderation"
        description="Take moderation actions and review history. All actions are logged."
        icon={<ShieldCheck className="size-5" />}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Take action</CardTitle>
            <CardDescription>Select an action and target. Dangerous actions require confirmation.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {ACTIONS.map((a) => (
                <Button
                  key={a.type}
                  variant={selected === a.type ? "default" : "secondary"}
                  size="sm"
                  onClick={() => setSelected(a.type)}
                >
                  {a.icon} {a.label}
                </Button>
              ))}
            </div>
            <p className="text-sm text-muted-foreground">{current.desc}</p>
            <div>
              <Label>Target user ID</Label>
              <Input className="mt-2" placeholder="e.g. 123456789012345678" value={targetId} onChange={(e) => setTargetId(e.target.value)} />
            </div>
            <div>
              <Label>Reason</Label>
              <Textarea className="mt-2" placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            {current.timed && (
              <div>
                <Label>Duration</Label>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {[
                    { label: "10 min", seconds: 600 },
                    { label: "30 min", seconds: 1800 },
                    { label: "1 hour", seconds: 3600 },
                  ].map((option) => (
                    <Button
                      key={option.seconds}
                      type="button"
                      size="sm"
                      variant={duration === option.seconds ? "default" : "secondary"}
                      onClick={() => setDuration(option.seconds)}
                    >
                      {option.label}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            <Button variant={current.danger ? "destructive" : "default"} onClick={submit} disabled={loading} className="w-full">
              {current.icon} {current.label} member
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2"><Gavel className="size-4 text-arctic" /> Recent actions</CardTitle>
            <Badge variant="secondary">{actions.length}</Badge>
          </CardHeader>
          <CardContent className="space-y-1">
            {actions.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-background px-4 py-8 text-center">
                <Gavel className="mx-auto size-5 text-muted-foreground" />
                <p className="mt-2 text-sm font-medium text-snow">No moderation history yet</p>
                <p className="mt-1 text-xs text-muted-foreground">Actions from this panel will appear here with their execution status.</p>
              </div>
            ) : actions.slice(0, 12).map((action) => {
              const status = action.status ?? "RECORDED";
              const statusVariant: "destructive" | "success" | "secondary" =
                status === "FAILED" ? "destructive" : status === "EXECUTED" ? "success" : "secondary";
              return (
                <div key={action.id} className="flex items-center gap-3 rounded-xl border border-transparent px-2 py-2.5 transition-colors hover:border-border hover:bg-secondary">
                  <div className="grid size-9 place-items-center rounded-lg border border-border bg-background">
                    <Gavel className="size-4 text-frost" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-snow"><span className="capitalize">{String(action.type).replaceAll("_", " ")}</span> · {action.targetTag || action.targetId}</p>
                    <p className="truncate text-xs text-muted-foreground">{action.reason || "No reason"} — {action.moderatorId}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Badge variant={statusVariant}>{String(status).toLowerCase()}</Badge>
                    <span className="text-[10px] text-muted-foreground">{timeAgo(action.createdAt)}</span>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-3">
        {[
          { icon: <Lock className="size-5" />, label: "Channel locking", desc: "Lock and unlock channels instantly." },
          { icon: <VolumeX className="size-5" />, label: "Slowmode", desc: "Throttle chat during busy periods." },
          { icon: <Timer className="size-5" />, label: "Purge tools", desc: "Bulk delete by user, links, images, and more." },
        ].map((q) => (
          <Card key={q.label} hover className="p-5">
            <div className="mb-3 grid size-10 place-items-center rounded-xl bg-primary/10 border border-white/10 text-arctic">{q.icon}</div>
            <p className="font-medium text-snow">{q.label}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{q.desc}</p>
          </Card>
        ))}
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={execute}
        loading={loading}
        destructive
        title={`${current.label} this member?`}
        description={`You are about to ${current.label.toLowerCase()} user ${targetId}. This action will be logged.`}
        confirmLabel={current.label}
        consequences={[
          selected === "ban" ? "The member will be permanently removed and unable to rejoin." : "",
          selected === "kick" ? "The member will be removed but can rejoin with an invite." : "",
          "This action is recorded in the moderation audit log.",
        ].filter(Boolean)}
      />
    </div>
  );
}

export default function ModerationPage() {
  return <ModuleGate moduleKey="moderation"><ModerationInner /></ModuleGate>;
}
