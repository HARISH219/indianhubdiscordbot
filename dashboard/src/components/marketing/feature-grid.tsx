import {
  ShieldCheck,
  Lock,
  Mic,
  Bot,
  DoorOpen,
  Gift,
  Ticket,
  UserPlus,
  Moon,
  ScrollText,
  Eye,
  Wrench,
} from "lucide-react";
import { Card } from "@/components/ui/card";

const features = [
  { icon: ShieldCheck, title: "Moderation", desc: "Warn, ban, kick, mute, purge, lock, and review the full action history." },
  { icon: Lock, title: "Anti-nuke", desc: "Protect critical server actions with whitelists, limits, and owner controls." },
  { icon: Bot, title: "Auto moderation", desc: "Set spam, link, raid, and content rules from one operational panel." },
  { icon: Ticket, title: "Support tickets", desc: "Build panels, route requests, assign staff, and keep transcripts." },
  { icon: Mic, title: "Voice rooms", desc: "Create temporary voice channels with clear owner controls and cleanup." },
  { icon: DoorOpen, title: "Member journey", desc: "Coordinate welcome, goodbye, auto roles, and direct messages." },
  { icon: Gift, title: "Giveaways", desc: "Create, track, close, and reroll community giveaways." },
  { icon: UserPlus, title: "Self roles", desc: "Let members assign approved roles through reactions and buttons." },
  { icon: Moon, title: "AFK system", desc: "Track member availability and handle mention responses automatically." },
  { icon: Eye, title: "Message recovery", desc: "Review recently deleted and edited messages when context matters." },
  { icon: ScrollText, title: "Event logging", desc: "Route server events into useful, readable audit channels." },
  { icon: Wrench, title: "Utilities", desc: "Run polls, reminders, embeds, information commands, and daily tools." },
];

export function FeatureGrid() {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {features.map((feature, index) => (
        <Card key={feature.title} hover className="h-full p-5">
          <div className="flex items-start justify-between gap-4">
            <div className="grid size-10 place-items-center rounded-[10px] border border-white/10 bg-white/[0.04] text-foreground">
              <feature.icon className="size-5" />
            </div>
            <span className="font-mono text-[10px] font-semibold tracking-wider text-muted-foreground">
              {String(index + 1).padStart(2, "0")}
            </span>
          </div>
          <h3 className="mt-5 font-semibold text-snow">{feature.title}</h3>
          <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{feature.desc}</p>
        </Card>
      ))}
    </div>
  );
}
