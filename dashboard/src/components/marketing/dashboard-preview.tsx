import { Activity, CheckCircle2, Hash, ShieldCheck, Ticket, Users } from "lucide-react";

const metrics = [
  { icon: Users, label: "Members", value: "1,284" },
  { icon: ShieldCheck, label: "Protection", value: "Active" },
  { icon: Activity, label: "Actions today", value: "248" },
];

export function DashboardPreview() {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-glass">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="grid size-8 place-items-center rounded-lg bg-primary text-xs font-bold text-primary-foreground">IH</div>
          <div>
            <p className="text-xs font-semibold text-snow">Indian Hub Community</p>
            <p className="text-[10px] text-muted-foreground">Operations overview</p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-[10px] font-medium text-success">
          <span className="size-1.5 rounded-full bg-success" /> Bot online
        </div>
      </div>

      <div className="grid md:grid-cols-[138px_minmax(0,1fr)]">
        <aside className="hidden border-r border-border bg-background/40 p-3 md:block">
          <p className="px-2 text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Workspace</p>
          <div className="mt-2 space-y-1">
            {["Overview", "Moderation", "Anti-nuke", "Tickets", "Logging"].map((item, index) => (
              <div
                key={item}
                className={index === 0 ? "rounded-lg bg-primary/10 px-2 py-2 text-[11px] font-medium text-primary" : "rounded-lg px-2 py-2 text-[11px] text-muted-foreground"}
              >
                {item}
              </div>
            ))}
          </div>
        </aside>

        <div className="p-4 sm:p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">Live workspace</p>
              <h3 className="mt-1 text-base font-semibold text-snow">Server control centre</h3>
            </div>
            <span className="rounded-md border border-success/25 bg-success/10 px-2 py-1 text-[10px] font-semibold text-success">All systems normal</span>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2.5">
            {metrics.map((metric) => (
              <div key={metric.label} className="rounded-[10px] border border-border bg-background p-3">
                <metric.icon className="size-4 text-primary" />
                <p className="mt-3 text-sm font-semibold text-snow sm:text-base">{metric.value}</p>
                <p className="mt-0.5 text-[9px] text-muted-foreground sm:text-[10px]">{metric.label}</p>
              </div>
            ))}
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-[1.2fr_0.8fr]">
            <div className="rounded-[10px] border border-border bg-background p-3.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-snow">Recent operations</p>
                <span className="text-[9px] text-muted-foreground">Live</span>
              </div>
              <div className="mt-3 space-y-2.5">
                {[
                  { icon: ShieldCheck, text: "Raid protection checked", time: "2m" },
                  { icon: Ticket, text: "Ticket routed to Support", time: "8m" },
                  { icon: Hash, text: "Logging channel synced", time: "14m" },
                ].map((event) => (
                  <div key={event.text} className="flex items-center gap-2.5">
                    <span className="grid size-7 place-items-center rounded-md border border-border bg-card text-success"><event.icon className="size-3.5" /></span>
                    <span className="min-w-0 flex-1 truncate text-[10px] text-frost">{event.text}</span>
                    <span className="text-[9px] text-muted-foreground">{event.time}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-[10px] border border-border bg-background p-3.5">
              <p className="text-xs font-semibold text-snow">Module status</p>
              <div className="mt-3 space-y-2.5">
                {["AutoMod", "Welcome", "Voice Master", "Giveaways"].map((module) => (
                  <div key={module} className="flex items-center justify-between text-[10px]">
                    <span className="text-frost">{module}</span>
                    <CheckCircle2 className="size-3.5 text-success" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
