"use client";

import { useTranslations } from "next-intl";
import { Building2, Hotel, LayoutGrid, Store, UtensilsCrossed } from "lucide-react";
import type { ComponentType } from "react";

import { cn } from "@/lib/utils";
import { INDUSTRIES, type Industry, type LibraryFilter, type Use } from "@/lib/library/tags";

const INDUSTRY_ICON: Record<Industry | "all", ComponentType<{ className?: string }>> = {
  all: LayoutGrid,
  general: Store,
  restaurant: UtensilsCrossed,
  hotel: Hotel,
};

function Chip(props: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={props.active}
      onClick={props.onClick}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors [&_svg]:size-3.5",
        props.active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {props.children}
    </button>
  );
}

/**
 * Industry and use chips for every ready-made picker (templates,
 * automations, flows). Industry first, because people think "I run a
 * hotel" before "I need a reminder"; uses shown are only those that
 * exist for the chosen industry, so no chip leads to an empty list.
 */
export function LibraryFilterBar(props: {
  value: LibraryFilter;
  uses: Use[];
  onChange: (next: LibraryFilter) => void;
}) {
  const t = useTranslations("Library");
  const { value, uses, onChange } = props;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("industryLabel")}>
        {(["all", ...INDUSTRIES] as const).map((industry) => {
          const Icon = INDUSTRY_ICON[industry] ?? Building2;
          return (
            <Chip
              key={industry}
              active={value.industry === industry}
              onClick={() => onChange({ industry, use: "all" })}
            >
              <Icon />
              {industry === "all" ? t("allIndustries") : t(`industries.${industry}`)}
            </Chip>
          );
        })}
      </div>
      {uses.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("useLabel")}>
          <Chip active={value.use === "all"} onClick={() => onChange({ ...value, use: "all" })}>
            {t("allUses")}
          </Chip>
          {uses.map((use) => (
            <Chip key={use} active={value.use === use} onClick={() => onChange({ ...value, use })}>
              {t(`uses.${use}`)}
            </Chip>
          ))}
        </div>
      )}
    </div>
  );
}

/** Small tag line under a library card: "Hotel · Reservation". */
export function LibraryTagLine(props: { industries: readonly Industry[]; uses: readonly Use[] }) {
  const t = useTranslations("Library");
  const parts = [
    ...props.industries.map((i) => t(`industries.${i}`)),
    ...props.uses.map((u) => t(`uses.${u}`)),
  ];
  return <p className="text-xs text-muted-foreground">{parts.join(" · ")}</p>;
}
