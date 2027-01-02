import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getSessionUser } from "@/lib/authz";
import { Logo } from "@/components/logo";
import { Badge } from "@/components/ui/badge";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!user.isAdmin) redirect("/servers");

  return (
    <div className="relative z-10 min-h-screen">
      <header className="border-b border-border bg-secondary/90 backdrop-blur-md">
        <div className="container flex h-16 items-center justify-between">
          <div className="flex items-center gap-3">
            <Logo size="sm" />
            <Badge>Admin</Badge>
          </div>
          <Link href="/servers" className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-snow">
            <ArrowLeft className="size-4" /> Back to dashboard
          </Link>
        </div>
      </header>
      <main className="container py-8">{children}</main>
    </div>
  );
}
