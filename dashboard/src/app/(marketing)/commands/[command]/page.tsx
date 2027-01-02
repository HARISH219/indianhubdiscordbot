import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CommandDetail } from "@/components/commands/command-detail";
import { MarketingHeader } from "@/components/marketing/marketing-header";
import { getCommand } from "@/lib/commands";

interface CommandPageProps {
  params: { command: string };
}

export function generateMetadata({ params }: CommandPageProps): Metadata {
  const command = getCommand(params.command);
  if (!command) return { title: "Command not found — Indian Hub Dashboard" };
  return {
    title: `/${command.name} — Indian Hub Command Reference`,
    description: command.description,
  };
}

export default function CommandPage({ params }: CommandPageProps) {
  const command = getCommand(params.command);
  if (!command) notFound();

  return (
    <div className="min-h-screen">
      <MarketingHeader />
      <CommandDetail command={command} />
    </div>
  );
}
