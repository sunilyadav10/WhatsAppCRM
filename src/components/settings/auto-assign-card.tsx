"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, Shuffle } from "lucide-react";
import { useTranslations } from "next-intl";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

interface Member {
  user_id: string;
  full_name: string | null;
  account_role: string;
}

interface Draft {
  enabled: boolean;
  onlineOnly: boolean;
  /** Selected user ids. Everyone selected is saved as null (= all). */
  pool: string[];
}

const CAN_REPLY = new Set(["owner", "admin", "agent"]);

/**
 * Settings > Inbox: hand new chats to teammates automatically, so no
 * customer waits in an unowned chat.
 */
export function AutoAssignCard() {
  const { accountId, canEditSettings, profileLoading } = useAuth();
  const t = useTranslations("Settings.inbox.autoAssign");
  const [members, setMembers] = useState<Member[]>([]);
  const [saved, setSaved] = useState<Draft | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    const db = createClient();
    Promise.all([
      db
        .from("accounts")
        .select("auto_assign_enabled, auto_assign_pool, auto_assign_online_only")
        .eq("id", accountId)
        .maybeSingle(),
      db.from("profiles").select("user_id, full_name, account_role").eq("account_id", accountId),
    ]).then(([acc, prof]) => {
      if (cancelled) return;
      if (acc.error || !acc.data || prof.error) {
        toast.error(t("loadFailed"));
        return;
      }
      const team = ((prof.data ?? []) as Member[]).filter((m) => CAN_REPLY.has(m.account_role));
      setMembers(team);
      const pool = (acc.data.auto_assign_pool as string[] | null) ?? null;
      const loaded: Draft = {
        enabled: Boolean(acc.data.auto_assign_enabled),
        onlineOnly: Boolean(acc.data.auto_assign_online_only),
        pool: pool && pool.length > 0 ? pool.filter((id) => team.some((m) => m.user_id === id)) : team.map((m) => m.user_id),
      };
      setSaved(loaded);
      setDraft(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [accountId, t]);

  const disabled = !canEditSettings || profileLoading || !draft;
  const dirty = Boolean(draft && saved) && JSON.stringify(draft) !== JSON.stringify(saved);
  const emptyPool = Boolean(draft?.enabled) && (draft?.pool.length ?? 0) === 0;

  function toggleMember(id: string, on: boolean) {
    setDraft((d) =>
      d ? { ...d, pool: on ? [...new Set([...d.pool, id])] : d.pool.filter((x) => x !== id) } : d,
    );
  }

  async function handleSave() {
    if (!accountId || !draft || !dirty || emptyPool) return;
    setSaving(true);
    const everyone = members.every((m) => draft.pool.includes(m.user_id));
    const { error } = await createClient()
      .from("accounts")
      .update({
        auto_assign_enabled: draft.enabled,
        auto_assign_online_only: draft.onlineOnly,
        auto_assign_pool: everyone ? null : draft.pool,
      })
      .eq("id", accountId);
    setSaving(false);
    if (error) {
      toast.error(t("saveFailed"));
      return;
    }
    setSaved(draft);
    toast.success(t("saveSuccess"));
  }

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <Shuffle className="size-4 text-primary" />
          {t("title")}
        </CardTitle>
        <CardDescription className="text-muted-foreground">{t("description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <Label htmlFor="auto-assign-enabled" className="text-foreground">
              {t("enabled")}
            </Label>
            <p className="text-xs text-muted-foreground">{t("enabledHint")}</p>
          </div>
          <Switch
            id="auto-assign-enabled"
            checked={draft?.enabled ?? false}
            onCheckedChange={(v) => setDraft((d) => (d ? { ...d, enabled: Boolean(v) } : d))}
            disabled={disabled}
          />
        </div>

        {draft?.enabled && (
          <>
            <div className="space-y-2">
              <p className="text-sm text-foreground">{t("pool")}</p>
              <ul className="space-y-2">
                {members.map((m) => (
                  <li key={m.user_id} className="flex items-center gap-2">
                    <Checkbox
                      id={`pool-${m.user_id}`}
                      checked={draft.pool.includes(m.user_id)}
                      onCheckedChange={(v) => toggleMember(m.user_id, Boolean(v))}
                      disabled={disabled}
                    />
                    <Label htmlFor={`pool-${m.user_id}`} className="text-sm font-normal text-foreground">
                      {m.full_name || t("unnamed")}
                    </Label>
                    <span className="text-xs text-muted-foreground">{m.account_role}</span>
                  </li>
                ))}
              </ul>
              {emptyPool && <p className="text-xs text-destructive">{t("poolRequired")}</p>}
            </div>

            <div className="flex items-start justify-between gap-4 border-t border-border pt-4">
              <div>
                <Label htmlFor="auto-assign-online" className="text-foreground">
                  {t("onlineOnly")}
                </Label>
                <p className="text-xs text-muted-foreground">{t("onlineOnlyHint")}</p>
              </div>
              <Switch
                id="auto-assign-online"
                checked={draft.onlineOnly}
                onCheckedChange={(v) => setDraft((d) => (d ? { ...d, onlineOnly: Boolean(v) } : d))}
                disabled={disabled}
              />
            </div>
            <p className="text-xs text-muted-foreground">{t("aiNote")}</p>
          </>
        )}

        {!canEditSettings && <p className="text-xs text-muted-foreground">{t("adminOnlyHint")}</p>}

        {canEditSettings && (
          <Button onClick={handleSave} disabled={saving || !dirty || emptyPool}>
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
