"use client";

import { useEffect, useState } from "react";
import { BellOff, BellRing } from "lucide-react";
import { format } from "date-fns";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";

import { getDateLocale } from "@/i18n/date-locale";
import { cn } from "@/lib/utils";
import type { Contact } from "@/types";

type ConsentFields = Pick<Contact, "opted_out_at" | "consent_source" | "consent_updated_at">;

interface ConsentControlProps {
  contactId: string;
  value: ConsentFields;
  /** Agents and above can change it; viewers only see the state. */
  canEdit: boolean;
  onChange?: (next: ConsentFields) => void;
  className?: string;
}

/**
 * Marketing consent for one contact: shows whether broadcasts reach
 * them, how that was decided, and lets an agent record a change.
 */
export function ConsentControl({ contactId, value, canEdit, onChange, className }: ConsentControlProps) {
  const t = useTranslations("Contacts.consent");
  const dateLocale = getDateLocale(useLocale());
  const [state, setState] = useState<ConsentFields>(value);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setState(value);
  }, [value.opted_out_at, value.consent_source, value.consent_updated_at]); // eslint-disable-line react-hooks/exhaustive-deps

  const optedOut = Boolean(state.opted_out_at);
  const sourceLabel = state.consent_source ? t(`source.${state.consent_source}`) : null;

  async function toggle() {
    setSaving(true);
    try {
      const res = await fetch(`/api/contacts/${contactId}/consent`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: optedOut ? "opt_in" : "opt_out" }),
      });
      const body = (await res.json().catch(() => null)) as { contact?: ConsentFields; error?: string } | null;
      if (!res.ok || !body?.contact) throw new Error(body?.error || t("saveFailed"));
      const next: ConsentFields = {
        opted_out_at: body.contact.opted_out_at ?? null,
        consent_source: body.contact.consent_source ?? null,
        consent_updated_at: body.contact.consent_updated_at ?? null,
      };
      setState(next);
      onChange?.(next);
      toast.success(next.opted_out_at ? t("optedOutToast") : t("optedInToast"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  const Icon = optedOut ? BellOff : BellRing;

  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-lg px-3 py-2 text-sm",
        optedOut ? "bg-destructive/10" : "bg-transparent",
        className,
      )}
    >
      <Icon
        className={cn("mt-0.5 h-4 w-4 shrink-0", optedOut ? "text-destructive" : "text-muted-foreground")}
        aria-hidden
      />
      <div className="min-w-0 flex-1 text-left">
        <p className={cn("font-medium", optedOut ? "text-destructive" : "text-foreground")}>
          {optedOut ? t("optedOut") : t("subscribed")}
        </p>
        <p className="text-xs text-muted-foreground">
          {optedOut
            ? state.opted_out_at
              ? t("optedOutDetail", {
                  date: format(new Date(state.opted_out_at), "d MMM yyyy", { locale: dateLocale }),
                  source: sourceLabel ?? t("source.agent"),
                })
              : t("optedOutHint")
            : t("subscribedHint")}
        </p>
      </div>
      {canEdit && (
        <button
          type="button"
          onClick={() => void toggle()}
          disabled={saving}
          style={{ cursor: saving ? "not-allowed" : "pointer" }}
          className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/10 disabled:opacity-50"
        >
          {optedOut ? t("resubscribe") : t("markOptedOut")}
        </button>
      )}
    </div>
  );
}
