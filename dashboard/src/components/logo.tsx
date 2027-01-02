import { cn } from "@/lib/utils";
import { BRAND } from "@/lib/brand";

export function Logo({
  className,
  showText = true,
  size = "md",
}: {
  className?: string;
  showText?: boolean;
  size?: "sm" | "md" | "lg";
}) {
  const dims = size === "lg" ? "size-12" : size === "sm" ? "size-8" : "size-10";
  const primaryText = size === "lg" ? "text-xl" : size === "sm" ? "text-sm" : "text-base";

  return (
    <div className={cn("inline-flex items-center gap-3", className)}>
      <div
        className={cn(
          "grid shrink-0 place-items-center overflow-hidden rounded-[10px] border border-white/10 bg-white/[0.04] text-primary",
          dims
        )}
      >
        {BRAND.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={BRAND.logoUrl}
            alt={`${BRAND.shortName} logo`}
            className="size-full object-cover"
          />
        ) : (
          <svg viewBox="0 0 32 32" aria-hidden="true" className="size-[62%]" fill="none">
            <path d="M7 6v20" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" />
            <path d="M14 6v20M25 6v20M14 16h11" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" />
          </svg>
        )}
      </div>
      {showText && (
        <span className="min-w-0 leading-none">
          <span className={cn("block whitespace-nowrap font-display font-bold tracking-[-0.025em] text-snow", primaryText)}>
            {BRAND.shortName}
          </span>
          <span className="mt-1 block text-[9px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            {BRAND.productLabel}
          </span>
        </span>
      )}
    </div>
  );
}
