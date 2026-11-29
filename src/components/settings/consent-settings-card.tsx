"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { BellOff, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import {
  DEFAULT_OPT_IN_KEYWORDS,
  DEFAULT_OPT_OUT_KEYWORDS,
  MAX_KEYWORDS,
  cleanKeywordList,
} from "@/lib/consent/keywords";
import { Button } from "@/components/ui/button";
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

const MAX_REPLY_LEN = 1000;

interface Draft {
  enabled: boolean;
  optOut: string;
  optIn: string;
  optOutReply: string;
  optInReply: string;
}

function listToText(list: readonly string[] | null | undefined, fallback: readonly string[]): string {
  return (list && list.length > 0 ? list : fallback).join(", ");
}

function textToList(text: string): string[] {
  return cleanKeywordList(text.split(/[,\n]/)) ?? [];
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/**
 * Settings > Inbox: the words that opt a customer out of (or back into)
 * marketing, and the confirmation sent back.
 */
export function ConsentSettingsCard() {
  const { accountId, canEditSettings, profileLoading } = useAuth();
  const t = useTranslations("Settings.inbox.consent");
  const [saved, setSaved] = useState<Draft | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    createClient()
      .from("accounts")
      .select("consent_keywords_enabled, opt_out_keywords, opt_in_keywords, opt_out_reply, opt_in_reply")
      .eq("id", accountId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error || !data) {
          toast.error(t("loadFailed"));
          return;
        }
        const loaded: Draft = {
          enabled: data.consent_keywords_enabled !== false,
          optOut: listToText(data.opt_out_keywords, DEFAULT_OPT_OUT_KEYWORDS),
          optIn: listToText(data.opt_in_keywords, DEFAULT_OPT_IN_KEYWORDS),
          optOutReply: data.opt_out_reply ?? "",
          optInReply: data.opt_in_reply ?? "",
        };
        setSaved(loaded);
        setDraft(loaded);
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, t]);

  const disabled = !canEditSettings || profileLoading || !draft;
  const optOutList = draft ? textToList(draft.optOut) : [];
  const optInList = draft ? textToList(draft.optIn) : [];
  const overlap = optOutList.filter((k) => optInList.includes(k));
  const invalid = Boolean(draft?.enabled) && (optOutList.length === 0 || overlap.length > 0);
  const dirty = Boolean(draft && saved) && JSON.stringify(draft) !== JSON.stringify(saved);

  function patch(next: Partial<Draft>) {
    setDraft((prev) => (prev ? { ...prev, ...next } : prev));
  }

  async function handleSave() {
    if (!accountId || !draft || invalid || !dirty) return;
    setSaving(true);
    // Store NULL when the list matches the built-in defaults, so future
    // default improvements reach this account too.
    const { error } = await createClient()
      .from("accounts")
      .update({
        consent_keywords_enabled: draft.enabled,
        opt_out_keywords: sameList(optOutList, DEFAULT_OPT_OUT_KEYWORDS) ? null : optOutList,
        opt_in_keywords: sameList(optInList, DEFAULT_OPT_IN_KEYWORDS) ? null : optInList,
        opt_out_reply: draft.optOutReply.trim() || null,
        opt_in_reply: draft.optInReply.trim() || null,
      })
      .eq("id", accountId);
    setSaving(false);
    if (error) {
      toast.error(t("saveFailed"));
      return;
    }
    const normalised: Draft = {
      ...draft,
      optOut: optOutList.join(", "),
      optIn: optInList.join(", "),
      optOutReply: draft.optOutReply.trim(),
      optInReply: draft.optInReply.trim(),
    };
    setSaved(normalised);
    setDraft(normalised);
    toast.success(t("saveSuccess"));
  }

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <BellOff className="size-4 text-primary" />
          {t("title")}
        </CardTitle>
        <CardDescription className="text-muted-foreground">{t("description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <Label htmlFor="consent-enabled" className="text-foreground">
              {t("enabled")}
            </Label>
            <p className="text-xs text-muted-foreground">{t("enabledHint")}</p>
          </div>
          <Switch
            id="consent-enabled"
            checked={draft?.enabled ?? true}
            onCheckedChange={(v) => patch({ enabled: Boolean(v) })}
            disabled={disabled}
          />
        </div>

        <div className="grid gap-2">
          <Label htmlFor="opt-out-keywords" className="text-muted-foreground">
            {t("optOutKeywords")}
          </Label>
          <Textarea
            id="opt-out-keywords"
            rows={2}
            value={draft?.optOut ?? ""}
            onChange={(e) => patch({ optOut: e.target.value })}
            disabled={disabled || !draft?.enabled}
          />
        </div>

        <div className="grid gap-2">
          <Label htmlFor="opt-in-keywords" className="text-muted-foreground">
            {t("optInKeywords")}
          </Label>
          <Textarea
            id="opt-in-keywords"
            rows={2}
            value={draft?.optIn ?? ""}
            onChange={(e) => patch({ optIn: e.target.value })}
            disabled={disabled || !draft?.enabled}
          />
          <p className={invalid ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
            {overlap.length > 0
              ? t("overlap", { words: overlap.join(", ") })
              : draft?.enabled && optOutList.length === 0
                ? t("optOutRequired")
                : t("keywordsHint", { max: MAX_KEYWORDS })}
          </p>
        </div>

        <div className="grid gap-2">
          <Label htmlFor="opt-out-reply" className="text-muted-foreground">
            {t("optOutReply")}
          </Label>
          <Textarea
            id="opt-out-reply"
            rows={3}
            maxLength={MAX_REPLY_LEN}
            placeholder={t("optOutReplyPlaceholder")}
            value={draft?.optOutReply ?? ""}
            onChange={(e) => patch({ optOutReply: e.target.value })}
            disabled={disabled || !draft?.enabled}
          />
        </div>

        <div className="grid gap-2">
          <Label htmlFor="opt-in-reply" className="text-muted-foreground">
            {t("optInReply")}
          </Label>
          <Textarea
            id="opt-in-reply"
            rows={2}
            maxLength={MAX_REPLY_LEN}
            placeholder={t("optInReplyPlaceholder")}
            value={draft?.optInReply ?? ""}
            onChange={(e) => patch({ optInReply: e.target.value })}
            disabled={disabled || !draft?.enabled}
          />
          <p className="text-xs text-muted-foreground">
            {canEditSettings ? t("replyHint") : t("adminOnlyHint")}
          </p>
        </div>

        {canEditSettings && (
          <Button onClick={handleSave} disabled={saving || !dirty || invalid}>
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
