export const BRAND = {
  name: "Indian Hub Dashboard",
  shortName: "Indian Hub",
  productLabel: "Dashboard",
  tagline: "Discord operations, clearly managed.",
  description:
    "Indian Hub Dashboard brings moderation, security, automation, tickets, and community operations into one focused Discord control panel.",
  supportUrl: "https://discord.gg/indianhub",
  commandsUrl: "/commands",
  logoUrl: process.env.NEXT_PUBLIC_BRAND_LOGO_URL ?? "",
  bannerUrl: process.env.NEXT_PUBLIC_BRAND_BANNER_URL ?? "",
} as const;
