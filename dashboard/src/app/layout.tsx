import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Providers } from "@/components/providers";
import { BRAND } from "@/lib/brand";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#121310",
};

export const metadata: Metadata = {
  applicationName: BRAND.name,
  title: `${BRAND.name} — ${BRAND.tagline}`,
  description: BRAND.description,
  icons: { icon: "/favicon.svg" },
  openGraph: {
    title: BRAND.name,
    description: BRAND.description,
    type: "website",
  },
};

/**
 * Authenticated routes depend on the session, Discord, or database state, so
 * every route renders on demand instead of being exported at build time.
 */
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        {/* One global mount. position: fixed, so this is the single source of the
            obsidian + dot background for the entire app — marketing pages, login,
            servers, profile, admin, and every server's dashboard. Page-level
            wrappers must not paint their own solid bg-background over this. */}
        <div aria-hidden="true" className="dot-bg" />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
