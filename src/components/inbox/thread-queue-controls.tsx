"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { format } from "date-fns";
import { toast } from "sonner";
import { AlarmClock, AlarmClockOff, Check, ChevronDown, UsersRound } from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { getDateLocale } from "@/i18n/date-locale";
import { cn } from "@/lib/utils";
import {
  SNOOZE_PRESETS,
  isSnoozed,
  parseCustomSnooze,
  snoozeUntil,
  type SnoozePreset,
} from "@/lib/inbox/snooze";
import type { Conversation, Team } from "@/types";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Patch = Partial<Pick<Conversation, "snoozed_until" | "snoozed_by" | "team_id">>;

const TRIGGER =
  "inline-flex items-center justify-center h-7 gap-1 px-2 text-xs rounded-md hover:bg-muted";

async function saveConversation(id: string, patch: Patch): Promise<boolean> {
  const { error } = await createClient().from("conversations").update(patch).eq("id", id);
  if (error) console.error("Failed to update conversation:", error.message);
  return !error;
}

function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Hide a chat until later. It comes back on its own at the chosen time,
 * or straight away when the customer writes.
 */
export function SnoozeMenu({
  conversation,
  userId,
  now,
  onPatch,
  disabled,
}: {
  conversation: Conversation;
  userId: string | undefined;
  /** A ticking clock from the parent, so render stays pure. */
  now: number;
  onPatch: (patch: Patch) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("Inbox.snooze");
  const dateLocale = getDateLocale(useLocale());
  const [customOpen, setCustomOpen] = useState(false);
  const [customValue, setCustomValue] = useState("");
  const snoozed = isSnoozed(conversation, now);

  async function apply(until: Date | null) {
    const patch: Patch = until
      ? { snoozed_until: until.toISOString(), snoozed_by: userId ?? null }
      : { snoozed_until: null, snoozed_by: null };
    const ok = await saveConversation(conversation.id, patch);
    if (!ok) {
      toast.error(t("failed"));
      return;
    }
    onPatch(patch);
    toast.success(
      until
        ? t("snoozedToast", { time: format(until, "PP p", { locale: dateLocale }) })
        : t("unsnoozedToast"),
    );
  }

  function presetLabel(p: SnoozePreset): string {
    const when = snoozeUntil(p, new Date(now));
    const time = p === "1h" || p === "3h"
      ? format(when, "p", { locale: dateLocale })
      : format(when, "EEE p", { locale: dateLocale });
    return `${t(`preset.${p}`)} · ${time}`;
  }

  const customDate = parseCustomSnooze(customValue, now);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={disabled}
          aria-label={snoozed ? t("snoozed") : t("snooze")}
          title={snoozed ? t("snoozed") : t("snooze")}
          className={cn(TRIGGER, snoozed ? "text-primary" : "text-muted-foreground", "disabled:opacity-50")}
        >
          <AlarmClock className="h-3.5 w-3.5" />
          <span className="hidden @2xl/thread:inline">{snoozed ? t("snoozed") : t("snooze")}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60 border-border bg-popover">
          <DropdownMenuGroup>
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
              {t("menuHint")}
            </DropdownMenuLabel>
            {SNOOZE_PRESETS.map((p) => (
              <DropdownMenuItem key={p} onClick={() => void apply(snoozeUntil(p, new Date()))} className="text-sm">
                {presetLabel(p)}
              </DropdownMenuItem>
            ))}
            <DropdownMenuItem
              onClick={() => {
                setCustomValue(toLocalInput(snoozeUntil("tomorrow", new Date())));
                setCustomOpen(true);
              }}
              className="text-sm"
            >
              {t("custom")}
            </DropdownMenuItem>
          </DropdownMenuGroup>
          {snoozed && (
            <>
              <DropdownMenuSeparator className="bg-border" />
              <DropdownMenuItem onClick={() => void apply(null)} className="text-sm text-muted-foreground">
                <AlarmClockOff className="mr-2 h-3.5 w-3.5" />
                {t("unsnooze")}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={customOpen} onOpenChange={setCustomOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("customTitle")}</DialogTitle>
            <DialogDescription>{t("customDescription")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="snooze-custom">{t("customLabel")}</Label>
            <Input
              id="snooze-custom"
              type="datetime-local"
              value={customValue}
              min={toLocalInput(new Date(now))}
              onChange={(e) => setCustomValue(e.target.value)}
              aria-invalid={customValue !== "" && !customDate}
            />
            {customValue !== "" && !customDate && (
              <p className="text-xs text-destructive">{t("customInvalid")}</p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCustomOpen(false)}>
              {t("cancel")}
            </Button>
            <Button
              disabled={!customDate}
              onClick={() => {
                if (!customDate) return;
                setCustomOpen(false);
                void apply(customDate);
              }}
            >
              {t("confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Shown above the messages while a chat is snoozed. */
export function SnoozedBanner({
  conversation,
  now,
  onPatch,
  canEdit,
}: {
  conversation: Conversation;
  now: number;
  onPatch: (patch: Patch) => void;
  canEdit: boolean;
}) {
  const t = useTranslations("Inbox.snooze");
  const dateLocale = getDateLocale(useLocale());
  if (!isSnoozed(conversation, now) || !conversation.snoozed_until) return null;

  async function wake() {
    const patch: Patch = { snoozed_until: null, snoozed_by: null };
    if (!(await saveConversation(conversation.id, patch))) {
      toast.error(t("failed"));
      return;
    }
    onPatch(patch);
  }

  return (
    <div
      role="status"
      className="flex items-center justify-between gap-3 border-b border-border bg-muted/70 px-4 py-2 text-xs text-foreground"
    >
      <span className="flex min-w-0 items-center gap-2">
        <AlarmClock className="h-3.5 w-3.5 shrink-0 text-primary" />
        <span className="truncate">
          {t("bannerText", {
            time: format(new Date(conversation.snoozed_until), "PP p", { locale: dateLocale }),
          })}
        </span>
      </span>
      {canEdit && (
        <button
          type="button"
          onClick={() => void wake()}
          className="shrink-0 rounded-md px-2 py-1 font-medium text-primary hover:bg-background"
        >
          {t("unsnooze")}
        </button>
      )}
    </div>
  );
}

/** Move the chat into a team's queue, or take it out of every queue. */
export function TeamMenu({
  conversation,
  teams,
  onPatch,
  disabled,
}: {
  conversation: Conversation;
  teams: Team[];
  onPatch: (patch: Patch) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("Inbox.teams");
  if (teams.length === 0) return null;
  const current = teams.find((tm) => tm.id === conversation.team_id) ?? null;

  async function move(teamId: string | null) {
    if (teamId === (conversation.team_id ?? null)) return;
    const patch: Patch = { team_id: teamId };
    if (!(await saveConversation(conversation.id, patch))) {
      toast.error(t("moveFailed"));
      return;
    }
    onPatch(patch);
    const team = teams.find((tm) => tm.id === teamId);
    toast.success(team ? t("movedToast", { team: team.name }) : t("removedToast"));
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        aria-label={current ? t("inTeam", { team: current.name }) : t("chooseTeam")}
        title={current ? t("inTeam", { team: current.name }) : t("chooseTeam")}
        className={cn(TRIGGER, current ? "text-foreground" : "text-muted-foreground", "disabled:opacity-50")}
      >
        {current ? (
          <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: current.color }} />
        ) : (
          <UsersRound className="h-3.5 w-3.5" />
        )}
        <span className="hidden max-w-[8rem] truncate @2xl/thread:inline">
          {current ? current.name : t("team")}
        </span>
        <ChevronDown className="h-3 w-3" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56 border-border bg-popover">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
            {t("menuHint")}
          </DropdownMenuLabel>
          {teams.map((team) => (
            <DropdownMenuItem key={team.id} onClick={() => void move(team.id)} className="text-sm">
              <span className="mr-2 h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: team.color }} />
              <span className="flex-1 truncate">{team.name}</span>
              {team.id === conversation.team_id && <Check className="ml-2 h-3 w-3" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        {current && (
          <>
            <DropdownMenuSeparator className="bg-border" />
            <DropdownMenuItem onClick={() => void move(null)} className="text-sm text-muted-foreground">
              {t("noTeam")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
