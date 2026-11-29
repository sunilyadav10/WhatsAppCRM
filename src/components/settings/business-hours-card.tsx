"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Clock, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import {
  DAY_KEYS,
  MAX_AWAY_MESSAGE_LEN,
  defaultBusinessHours,
  isOpenAt,
  parseBusinessHours,
  type BusinessHours,
  type DayKey,
} from "@/lib/business-hours";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

interface Draft {
  hoursOn: boolean;
  hours: BusinessHours;
  awayOn: boolean;
  away: string;
}

function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function timeZones(): string[] {
  try {
    return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
  } catch {
    return [];
  }
}

/**
 * Settings > Inbox: opening hours per weekday, and the automatic reply
 * customers get when they write while the business is closed.
 */
export function BusinessHoursCard() {
  const { accountId, canEditSettings, profileLoading } = useAuth();
  const t = useTranslations("Settings.inbox.hours");
  const [saved, setSaved] = useState<Draft | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const zones = useMemo(() => timeZones(), []);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    createClient()
      .from("accounts")
      .select("business_hours, away_message_enabled, away_message")
      .eq("id", accountId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error || !data) {
          toast.error(t("loadFailed"));
          return;
        }
        const parsed = parseBusinessHours(data.business_hours);
        const loaded: Draft = {
          hoursOn: Boolean(parsed),
          hours: parsed ?? defaultBusinessHours(browserTimeZone()),
          awayOn: Boolean(data.away_message_enabled),
          away: data.away_message ?? "",
        };
        setSaved(loaded);
        setDraft(loaded);
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, t]);

  const disabled = !canEditSettings || profileLoading || !draft;
  const valid = draft ? parseBusinessHours(draft.hours) !== null : false;
  const awayMissing = Boolean(draft?.awayOn) && !draft?.away.trim();
  const dirty = Boolean(draft && saved) && JSON.stringify(draft) !== JSON.stringify(saved);
  const openNow = draft?.hoursOn && valid ? isOpenAt(draft.hours, new Date()) : null;

  function patch(next: Partial<Draft>) {
    setDraft((prev) => (prev ? { ...prev, ...next } : prev));
  }

  function setDay(day: DayKey, open: boolean) {
    if (!draft) return;
    const ranges = open ? [{ from: "09:00", to: "18:00" }] : [];
    patch({ hours: { ...draft.hours, days: { ...draft.hours.days, [day]: ranges } } });
  }

  function setTime(day: DayKey, field: "from" | "to", value: string) {
    if (!draft) return;
    const current = draft.hours.days[day][0] ?? { from: "09:00", to: "18:00" };
    patch({
      hours: {
        ...draft.hours,
        days: { ...draft.hours.days, [day]: [{ ...current, [field]: value }] },
      },
    });
  }

  async function handleSave() {
    if (!accountId || !draft || !dirty || (draft.hoursOn && !valid) || awayMissing) return;
    setSaving(true);
    const { error } = await createClient()
      .from("accounts")
      .update({
        business_hours: draft.hoursOn ? draft.hours : null,
        away_message_enabled: draft.hoursOn && draft.awayOn,
        away_message: draft.away.trim() || null,
      })
      .eq("id", accountId);
    setSaving(false);
    if (error) {
      toast.error(t("saveFailed"));
      return;
    }
    const normalised = { ...draft, awayOn: draft.hoursOn && draft.awayOn, away: draft.away.trim() };
    setSaved(normalised);
    setDraft(normalised);
    toast.success(t("saveSuccess"));
  }

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <Clock className="size-4 text-primary" />
          {t("title")}
        </CardTitle>
        <CardDescription className="text-muted-foreground">{t("description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <Label htmlFor="hours-enabled" className="text-foreground">
              {t("enabled")}
            </Label>
            <p className="text-xs text-muted-foreground">
              {openNow === null ? t("enabledHint") : openNow ? t("openNow") : t("closedNow")}
            </p>
          </div>
          <Switch
            id="hours-enabled"
            checked={draft?.hoursOn ?? false}
            onCheckedChange={(v) => patch({ hoursOn: Boolean(v) })}
            disabled={disabled}
          />
        </div>

        {draft?.hoursOn && (
          <>
            <div className="grid gap-2 sm:max-w-xs">
              <Label htmlFor="hours-tz" className="text-muted-foreground">
                {t("timezone")}
              </Label>
              <Input
                id="hours-tz"
                list="hours-tz-list"
                value={draft.hours.timezone}
                onChange={(e) => patch({ hours: { ...draft.hours, timezone: e.target.value } })}
                disabled={disabled}
                aria-invalid={!valid}
              />
              <datalist id="hours-tz-list">
                {zones.map((z) => (
                  <option key={z} value={z} />
                ))}
              </datalist>
            </div>

            <ul className="space-y-2">
              {DAY_KEYS.map((day) => {
                const range = draft.hours.days[day][0];
                const open = Boolean(range);
                return (
                  <li key={day} className="flex flex-wrap items-center gap-3">
                    <Switch
                      checked={open}
                      onCheckedChange={(v) => setDay(day, Boolean(v))}
                      disabled={disabled}
                      aria-label={t(`days.${day}`)}
                    />
                    <span className="w-24 text-sm text-foreground">{t(`days.${day}`)}</span>
                    {open ? (
                      <span className="flex items-center gap-2">
                        <Input
                          type="time"
                          value={range.from}
                          onChange={(e) => setTime(day, "from", e.target.value)}
                          disabled={disabled}
                          className="w-28"
                          aria-label={t("opensAt", { day: t(`days.${day}`) })}
                        />
                        <span className="text-xs text-muted-foreground">{t("to")}</span>
                        <Input
                          type="time"
                          value={range.to}
                          onChange={(e) => setTime(day, "to", e.target.value)}
                          disabled={disabled}
                          className="w-28"
                          aria-label={t("closesAt", { day: t(`days.${day}`) })}
                        />
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground">{t("closed")}</span>
                    )}
                  </li>
                );
              })}
            </ul>
            {!valid && <p className="text-xs text-destructive">{t("invalid")}</p>}

            <div className="flex items-start justify-between gap-4 border-t border-border pt-4">
              <div>
                <Label htmlFor="away-enabled" className="text-foreground">
                  {t("awayEnabled")}
                </Label>
                <p className="text-xs text-muted-foreground">{t("awayHint")}</p>
              </div>
              <Switch
                id="away-enabled"
                checked={draft.awayOn}
                onCheckedChange={(v) => patch({ awayOn: Boolean(v) })}
                disabled={disabled}
              />
            </div>
            {draft.awayOn && (
              <div className="grid gap-2">
                <Label htmlFor="away-message" className="text-muted-foreground">
                  {t("awayMessage")}
                </Label>
                <Textarea
                  id="away-message"
                  rows={3}
                  maxLength={MAX_AWAY_MESSAGE_LEN}
                  placeholder={t("awayPlaceholder")}
                  value={draft.away}
                  onChange={(e) => patch({ away: e.target.value })}
                  disabled={disabled}
                  aria-invalid={awayMissing}
                />
                {awayMissing && <p className="text-xs text-destructive">{t("awayRequired")}</p>}
              </div>
            )}
          </>
        )}

        {!canEditSettings && <p className="text-xs text-muted-foreground">{t("adminOnlyHint")}</p>}

        {canEditSettings && (
          <Button
            onClick={handleSave}
            disabled={saving || !dirty || (Boolean(draft?.hoursOn) && !valid) || awayMissing}
          >
            {saving ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                {t("saving")}
              </>
            ) : (
              t("save")
            )}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
