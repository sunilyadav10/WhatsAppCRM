"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, Star } from "lucide-react";
import { useTranslations } from "next-intl";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { CSAT_SCORES, CSAT_SCORE_LABEL, DEFAULT_CSAT_DELAY_MINUTES, DEFAULT_CSAT_QUESTION, DEFAULT_CSAT_THANKS } from "@/lib/csat";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const MAX_TEXT = 500;

interface Draft {
  enabled: boolean;
  question: string;
  thanks: string;
  delay: string;
}

function parseDelay(value: string): number | null {
  if (!/^\d{1,3}$/.test(value.trim())) return null;
  const n = Number(value);
  return n >= 0 && n <= 720 ? n : null;
}

/** Settings > Inbox: ask customers to rate the help after a chat is closed. */
export function CsatSettingsCard() {
  const { accountId, canEditSettings, profileLoading } = useAuth();
  const t = useTranslations("Settings.inbox.csat");
  const [saved, setSaved] = useState<Draft | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    createClient()
      .from("accounts")
      .select("csat_enabled, csat_question, csat_thanks, csat_delay_minutes")
      .eq("id", accountId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error || !data) {
          toast.error(t("loadFailed"));
          return;
        }
        const loaded: Draft = {
          enabled: data.csat_enabled === true,
          question: data.csat_question ?? "",
          thanks: data.csat_thanks ?? "",
          delay: String(data.csat_delay_minutes ?? DEFAULT_CSAT_DELAY_MINUTES),
        };
        setSaved(loaded);
        setDraft(loaded);
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, t]);

  const delay = draft ? parseDelay(draft.delay) : null;
  const dirty = !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved);
  const valid = delay !== null;
  const readOnly = !canEditSettings || profileLoading;

  async function save() {
    if (!accountId || !draft || !valid || !dirty) return;
    setSaving(true);
    const { error } = await createClient()
      .from("accounts")
      .update({
        csat_enabled: draft.enabled,
        csat_question: draft.question.trim() || null,
        csat_thanks: draft.thanks.trim() || null,
        csat_delay_minutes: delay,
      })
      .eq("id", accountId);
    setSaving(false);
    if (error) {
      toast.error(t("saveFailed"));
      return;
    }
    setSaved(draft);
    toast.success(t("saved"));
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <Star className="size-4 text-primary" aria-hidden />
          {t("title")}
        </CardTitle>
        <CardDescription>{t("description")}</CardDescription>
      </CardHeader>
      <CardContent>
        {!draft ? (
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
        ) : (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <Label htmlFor="csat-enabled" className="text-sm font-medium text-foreground">
                  {t("enabledLabel")}
                </Label>
                <p className="mt-0.5 text-xs text-muted-foreground">{t("enabledHint")}</p>
              </div>
              <Switch
                id="csat-enabled"
                checked={draft.enabled}
                disabled={readOnly}
                onCheckedChange={(v) => setDraft({ ...draft, enabled: v })}
              />
            </div>

            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="csat-question">{t("questionLabel")}</Label>
                  <Textarea
                    id="csat-question"
                    value={draft.question}
                    maxLength={MAX_TEXT}
                    rows={2}
                    disabled={readOnly}
                    placeholder={DEFAULT_CSAT_QUESTION}
                    onChange={(e) => setDraft({ ...draft, question: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="csat-thanks">{t("thanksLabel")}</Label>
                  <Textarea
                    id="csat-thanks"
                    value={draft.thanks}
                    maxLength={MAX_TEXT}
                    rows={2}
                    disabled={readOnly}
                    placeholder={DEFAULT_CSAT_THANKS}
                    onChange={(e) => setDraft({ ...draft, thanks: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="csat-delay">{t("delayLabel")}</Label>
                  <div className="flex items-center gap-2">
                    <Input
                      id="csat-delay"
                      value={draft.delay}
                      inputMode="numeric"
                      disabled={readOnly}
                      className="w-24"
                      aria-invalid={!valid}
                      onChange={(e) => setDraft({ ...draft, delay: e.target.value })}
                    />
                    <span className="text-sm text-muted-foreground">{t("minutes")}</span>
                  </div>
                  <p className={valid ? "text-xs text-muted-foreground" : "text-xs text-destructive"}>
                    {valid ? t("delayHint") : t("delayInvalid")}
                  </p>
                </div>
              </div>

              {/* What the customer sees. */}
              <div aria-label={t("previewLabel")} className="rounded-xl border border-border bg-muted/40 p-3">
                <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  {t("previewLabel")}
                </p>
                <div className="rounded-lg bg-card p-3 text-sm text-foreground shadow-sm">
                  <p className="whitespace-pre-wrap">{draft.question.trim() || DEFAULT_CSAT_QUESTION}</p>
                  <ul className="mt-3 space-y-1 border-t border-border pt-2 text-xs">
                    {CSAT_SCORES.map((s) => (
                      <li key={s} className="flex items-center justify-between text-muted-foreground">
                        <span className="text-foreground">{CSAT_SCORE_LABEL[s]}</span>
                        <span className="flex gap-0.5" aria-hidden>
                          {Array.from({ length: s }, (_, i) => (
                            <Star key={i} className="size-3 fill-amber-400 text-amber-400" />
                          ))}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
                <p className="mt-2 text-[11px] text-muted-foreground">{t("previewNote")}</p>
              </div>
            </div>

            <p className="text-xs text-muted-foreground">{t("rules")}</p>
            {!canEditSettings && !profileLoading && (
              <p className="text-xs text-muted-foreground">{t("adminOnlyHint")}</p>
            )}

            {!readOnly && (
              <div className="flex justify-end">
                <Button onClick={() => void save()} disabled={!dirty || !valid || saving}>
                  {saving && <Loader2 className="size-4 animate-spin" />}
                  {t("save")}
                </Button>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
