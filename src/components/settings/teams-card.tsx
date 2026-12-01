"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Loader2, Pencil, Plus, Trash2, UsersRound } from "lucide-react";
import { useTranslations } from "next-intl";

import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useTeams } from "@/hooks/use-teams";
import type { Team } from "@/types";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface Member {
  user_id: string;
  full_name: string | null;
  account_role: string;
}

const CAN_REPLY = new Set(["owner", "admin", "agent"]);

/** Calm, distinct colours that read on both themes. */
export const TEAM_COLORS = ["#e2531f", "#2f7ed8", "#23804f", "#a855f7", "#d97706", "#0f766e", "#be185d", "#475569"];

interface EditorState {
  team: Team | null;
  name: string;
  color: string;
  memberIds: string[];
}

/**
 * Settings > Inbox: team queues. Admins group teammates into teams
 * (Sales, Support). A chat moved into a team's queue is shown under that
 * team in the inbox and auto-assigned only to its members.
 */
export function TeamsCard() {
  const t = useTranslations("Settings.inbox.teams");
  const { accountId, canEditSettings } = useAuth();
  const { teams, members: memberships, reload, loaded } = useTeams();
  const [people, setPeople] = useState<Member[]>([]);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<Team | null>(null);
  const [openCounts, setOpenCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    const db = createClient();
    db.from("profiles")
      .select("user_id, full_name, account_role")
      .eq("account_id", accountId)
      .order("full_name")
      .then(({ data }) => {
        if (!cancelled) setPeople(((data ?? []) as Member[]).filter((m) => CAN_REPLY.has(m.account_role)));
      });
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  // Open chats per queue, so an admin can see the load before changing it.
  useEffect(() => {
    if (!accountId || teams.length === 0) return;
    let cancelled = false;
    const db = createClient();
    Promise.all(
      teams.map(async (team) => {
        const { count } = await db
          .from("conversations")
          .select("id", { count: "exact", head: true })
          .eq("team_id", team.id)
          .neq("status", "closed");
        return [team.id, count ?? 0] as const;
      }),
    ).then((rows) => {
      if (!cancelled) setOpenCounts(Object.fromEntries(rows));
    });
    return () => {
      cancelled = true;
    };
  }, [accountId, teams]);

  const membersByTeam = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const m of memberships) map.set(m.team_id, [...(map.get(m.team_id) ?? []), m.user_id]);
    return map;
  }, [memberships]);

  const nameOf = (id: string) => people.find((p) => p.user_id === id)?.full_name || t("unnamed");

  function openNew() {
    setEditor({
      team: null,
      name: "",
      color: TEAM_COLORS[teams.length % TEAM_COLORS.length],
      memberIds: [],
    });
  }

  function openEdit(team: Team) {
    setEditor({ team, name: team.name, color: team.color, memberIds: membersByTeam.get(team.id) ?? [] });
  }

  const trimmed = editor?.name.trim() ?? "";
  const duplicate =
    !!editor &&
    teams.some((tm) => tm.id !== editor.team?.id && tm.name.trim().toLowerCase() === trimmed.toLowerCase());
  const canSave = !!editor && trimmed.length > 0 && trimmed.length <= 60 && !duplicate;

  async function save() {
    if (!editor || !accountId || !canSave) return;
    setSaving(true);
    const db = createClient();
    let teamId = editor.team?.id ?? null;

    if (teamId) {
      const { error } = await db
        .from("teams")
        .update({ name: trimmed, color: editor.color })
        .eq("id", teamId);
      if (error) {
        setSaving(false);
        toast.error(t("saveFailed"));
        return;
      }
    } else {
      const { data, error } = await db
        .from("teams")
        .insert({ account_id: accountId, name: trimmed, color: editor.color })
        .select("id")
        .single();
      if (error || !data) {
        setSaving(false);
        toast.error(error?.code === "23505" ? t("duplicate") : t("saveFailed"));
        return;
      }
      teamId = data.id as string;
    }

    const before = new Set(membersByTeam.get(teamId) ?? []);
    const after = new Set(editor.memberIds);
    const toAdd = [...after].filter((id) => !before.has(id));
    const toRemove = [...before].filter((id) => !after.has(id));
    const results = await Promise.all([
      toAdd.length > 0
        ? db.from("team_members").insert(
            toAdd.map((user_id) => ({ team_id: teamId, user_id, account_id: accountId })),
          )
        : Promise.resolve({ error: null }),
      toRemove.length > 0
        ? db.from("team_members").delete().eq("team_id", teamId).in("user_id", toRemove)
        : Promise.resolve({ error: null }),
    ]);
    setSaving(false);
    if (results.some((r) => r.error)) {
      toast.error(t("membersFailed"));
    } else {
      toast.success(editor.team ? t("updated") : t("created"));
    }
    setEditor(null);
    reload();
  }

  async function confirmDelete() {
    if (!deleting) return;
    const { error } = await createClient().from("teams").delete().eq("id", deleting.id);
    if (error) {
      toast.error(t("deleteFailed"));
      return;
    }
    toast.success(t("deleted", { team: deleting.name }));
    setDeleting(null);
    reload();
  }

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <UsersRound className="size-4 text-primary" />
          {t("title")}
        </CardTitle>
        <CardDescription className="text-muted-foreground">{t("description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!loaded ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            {t("loading")}
          </div>
        ) : teams.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border px-4 py-6 text-center">
            <p className="text-sm font-medium text-foreground">{t("emptyTitle")}</p>
            <p className="mt-1 text-xs text-muted-foreground">{t("emptyHint")}</p>
          </div>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {teams.map((team) => {
              const ids = membersByTeam.get(team.id) ?? [];
              return (
                <li key={team.id} className="flex items-center gap-3 px-3 py-2.5">
                  <span className="h-3 w-3 shrink-0 rounded-sm" style={{ backgroundColor: team.color }} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{team.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {ids.length === 0
                        ? t("noMembers")
                        : ids.map(nameOf).join(", ")}
                      {" · "}
                      {t("openChats", { count: openCounts[team.id] ?? 0 })}
                    </p>
                  </div>
                  {canEditSettings && (
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t("editTeam", { team: team.name })}
                        title={t("edit")}
                        onClick={() => openEdit(team)}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t("deleteTeam", { team: team.name })}
                        title={t("delete")}
                        onClick={() => setDeleting(team)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {canEditSettings ? (
          <Button variant="outline" onClick={openNew}>
            <Plus className="size-4" />
            {t("add")}
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground">{t("adminOnlyHint")}</p>
        )}
      </CardContent>

      <Dialog open={!!editor} onOpenChange={(open) => !open && setEditor(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editor?.team ? t("editTitle") : t("newTitle")}</DialogTitle>
            <DialogDescription>{t("dialogDescription")}</DialogDescription>
          </DialogHeader>
          {editor && (
            <div className="space-y-4">
              <div className="grid gap-2">
                <Label htmlFor="team-name">{t("nameLabel")}</Label>
                <Input
                  id="team-name"
                  value={editor.name}
                  maxLength={60}
                  autoFocus
                  placeholder={t("namePlaceholder")}
                  onChange={(e) => setEditor({ ...editor, name: e.target.value })}
                  aria-invalid={duplicate}
                />
                {duplicate && <p className="text-xs text-destructive">{t("duplicate")}</p>}
              </div>
              <div className="grid gap-2">
                <span className="text-sm font-medium text-foreground">{t("colorLabel")}</span>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("colorLabel")}>
                  {TEAM_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={editor.color === c}
                      aria-label={c}
                      onClick={() => setEditor({ ...editor, color: c })}
                      className="h-7 w-7 rounded-full ring-offset-2 ring-offset-background transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[on=true]:ring-2 data-[on=true]:ring-foreground"
                      data-on={editor.color === c}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </div>
              <div className="grid gap-2">
                <span className="text-sm font-medium text-foreground">{t("membersLabel")}</span>
                {people.length === 0 ? (
                  <p className="text-xs text-muted-foreground">{t("noPeople")}</p>
                ) : (
                  <ul className="max-h-56 space-y-2 overflow-y-auto pr-1">
                    {people.map((p) => (
                      <li key={p.user_id} className="flex items-center gap-2">
                        <Checkbox
                          id={`team-member-${p.user_id}`}
                          checked={editor.memberIds.includes(p.user_id)}
                          onCheckedChange={(v) =>
                            setEditor({
                              ...editor,
                              memberIds: v
                                ? [...new Set([...editor.memberIds, p.user_id])]
                                : editor.memberIds.filter((id) => id !== p.user_id),
                            })
                          }
                        />
                        <Label
                          htmlFor={`team-member-${p.user_id}`}
                          className="text-sm font-normal text-foreground"
                        >
                          {p.full_name || t("unnamed")}
                        </Label>
                        <span className="text-xs text-muted-foreground">{p.account_role}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-xs text-muted-foreground">{t("membersHint")}</p>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditor(null)}>
              {t("cancel")}
            </Button>
            <Button onClick={() => void save()} disabled={!canSave || saving}>
              {saving && <Loader2 className="size-4 animate-spin" />}
              {t("save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("deleteTitle", { team: deleting?.name ?? "" })}</DialogTitle>
            <DialogDescription>{t("deleteDescription")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              {t("cancel")}
            </Button>
            <Button variant="destructive" onClick={() => void confirmDelete()}>
              {t("delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
