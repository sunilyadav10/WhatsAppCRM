import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";

/**
 * The StayWise laurel. Decorative wherever a text label sits beside
 * it, so the default alt is empty; pass `label` when it stands alone.
 */
export function BrandMark({
  className,
  label,
}: {
  className?: string;
  label?: string;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={BRAND.logoSrc}
      alt={label ?? ""}
      aria-hidden={label ? undefined : true}
      width={64}
      height={64}
      draggable={false}
      className={cn("size-8 shrink-0 select-none object-contain", className)}
    />
  );
}

/** Laurel + product name + "by StayWise". */
export function BrandLockup({
  className,
  size = "md",
}: {
  className?: string;
  size?: "md" | "lg";
}) {
  const large = size === "lg";
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <BrandMark className={large ? "size-12" : "size-8"} />
      <span className="flex min-w-0 flex-col leading-none">
        <span
          className={cn(
            "brand-wordmark truncate",
            large ? "text-3xl" : "text-[1.35rem]",
          )}
        >
          {BRAND.name}
        </span>
        <span
          className={cn(
            "mt-1 truncate font-medium uppercase tracking-[0.14em] opacity-70",
            large ? "text-[0.7rem]" : "text-[0.6rem]",
          )}
        >
          by {BRAND.owner}
        </span>
      </span>
    </span>
  );
}
