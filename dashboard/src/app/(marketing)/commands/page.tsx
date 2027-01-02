import { Suspense } from "react";
import { MarketingHeader } from "@/components/marketing/marketing-header";
import { CommandsExplorer } from "@/components/commands/commands-explorer";
import { Skeleton } from "@/components/ui/skeleton";
import { COMMANDS } from "@/lib/commands";

export const metadata = {
  title: "Command Reference — Indian Hub Dashboard",
  description: `Explore all ${COMMANDS.length} Indian Hub commands, organized by category.`,
};

export default function CommandsPage() {
  return (
    <div className="min-h-screen">
      <MarketingHeader />
      <Suspense fallback={<CommandsLoading />}>
        <CommandsExplorer />
      </Suspense>
    </div>
  );
}

function CommandsLoading() {
  return (
    <div className="container py-10">
      <div className="grid gap-8 lg:grid-cols-[240px_minmax(0,1fr)]">
        <Skeleton className="hidden h-[520px] rounded-xl lg:block" />
        <div className="space-y-6">
          <div className="flex flex-col justify-between gap-5 xl:flex-row">
            <div className="space-y-3">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-10 w-64" />
              <Skeleton className="h-5 w-full max-w-lg" />
            </div>
            <Skeleton className="h-12 w-full rounded-[10px] xl:max-w-sm" />
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 9 }).map((_, index) => (
              <Skeleton key={index} className="h-40 rounded-xl" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
