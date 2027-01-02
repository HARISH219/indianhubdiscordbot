import { cn } from "@/lib/utils";
import { BRAND } from "@/lib/brand";

export function BrandBanner({ className }: { className?: string }) {
  if (!BRAND.bannerUrl) return null;
  return (
    <div className={cn("relative w-full overflow-hidden rounded-xl border border-border shadow-glass", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={BRAND.bannerUrl} alt={`${BRAND.shortName} banner`} className="h-full w-full object-cover" />
      <div className="pointer-events-none absolute inset-0 bg-black/25" />
    </div>
  );
}
