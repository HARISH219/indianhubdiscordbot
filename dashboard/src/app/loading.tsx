import { Loader2 } from "lucide-react";
import { Logo } from "@/components/logo";

export default function Loading() {
  return (
    <div className="relative z-10 grid min-h-screen place-items-center bg-background p-4">
      <div className="flex flex-col items-center rounded-xl border border-border bg-card px-8 py-7 shadow-glass">
        <Logo size="sm" />
        <Loader2 className="mt-6 size-5 animate-spin text-muted-foreground" />
        <p className="mt-2 text-xs font-medium text-muted-foreground">Opening your dashboard…</p>
      </div>
    </div>
  );
}
