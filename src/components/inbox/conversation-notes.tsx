"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { format } from "date-fns";
import { toast } from "sonner";
import { AtSign, Loader2, Lock, StickyNote, Trash2 } from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { getDateLocale } from "@/i18n/date-locale";
import { cn } from "@/lib/utils";
import {
  activeMentionQuery,
  filterMentionables,
  resolveMentions,
  splitMentions,
  type Mentionable,
} from "@/lib/inbox/mentions";
import type { ConversationNote } from "@/types";

export const NOTE_MAX_LENGTH = 4000;

function upsert(list: ConversationNote[], note: ConversationNote): ConversationNote[] {
  const i = list.findIndex((n) => n.id === note.id);
  const next = i >= 0 ? list.map((n) => (n.id === note.id ? note : n)) : [...list, note];
  return next.sort((a, b) => a.created_at.localeCompare(b.created_at));
}

/**
 * Internal notes for one chat, kept live. Notes are only ever shown to
 * teammates; nothing here reaches WhatsApp.
 */
export function useConversationNotes(conversationId: string | undefined, resyncToken = 0) {
  const [state, setState] = useState<{ id: string; notes: ConversationNote[] } | null>(null);

  useEffect(() => {
    if (!conversationId) return;
    let cancelled = false;
    const db = createClient();
    db.from("conversation_notes")
      .select("*")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true })
      .limit(500)
      .then(({ data, error }) => {
        if (cancelled) return;
        // A missing table (migration not applied) just means no notes.
        setState({ id: conversationId, notes: error ? [] : ((data ?? []) as ConversationNote[]) });
      });

    const channel = db
      .channel(`notes-${conversationId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "conversation_notes",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          setState((prev) => {
            if (!prev || prev.id !== conversationId) return prev;
            if (payload.eventType === "DELETE") {
              const oldId = (payload.old as { id?: string }).id;
              return { ...prev, notes: prev.notes.filter((n) => n.id !== oldId) };
            }
            return { ...prev, notes: upsert(prev.notes, payload.new as ConversationNote) };
          });
        },
      )
      .subscribe();

    return () => {
      cancelled = true;
      void db.removeChannel(channel);
    };
  }, [conversationId, resyncToken]);

  const notes = useMemo(
    () => (state && state.id === conversationId ? state.notes : []),
    [state, conversationId],
  );

  const addLocal = useCallback(
    (note: ConversationNote) =>
      setState((prev) => (prev && prev.id === note.conversation_id ? { ...prev, notes: upsert(prev.notes, note) } : prev)),
    [],
  );
  const removeLocal = useCallback(
    (id: string) => setState((prev) => (prev ? { ...prev, notes: prev.notes.filter((n) => n.id !== id) } : prev)),
    [],
  );

  return { notes, addLocal, removeLocal };
}

/** A note inside the chat. Styled apart from customer messages so it
 *  can never be mistaken for something the customer saw. */
export function NoteBubble({
  note,
  authorName,
  memberNames,
  canDelete,
  onDeleted,
}: {
  note: ConversationNote;
  authorName: string;
  memberNames: string[];
  canDelete: boolean;
  onDeleted: (id: string) => void;
}) {
  const t = useTranslations("Inbox.notes");
  const dateLocale = getDateLocale(useLocale());
  const [deleting, setDeleting] = useState(false);
  const parts = useMemo(() => splitMentions(note.body, memberNames), [note.body, memberNames]);

  async function remove() {
    setDeleting(true);
    const { error } = await createClient().from("conversation_notes").delete().eq("id", note.id);
    setDeleting(false);
    if (error) {
      toast.error(t("deleteFailed"));
      return;
    }
    onDeleted(note.id);
  }

  return (
    <div className="flex justify-center py-1.5">
      <div className="group relative w-full max-w-[min(32rem,92%)] rounded-lg border border-amber-300/70 bg-amber-50 px-3 py-2 text-sm text-amber-950 shadow-sm dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-100">
        <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
          <StickyNote className="h-3 w-3" />
          <span className="truncate">{t("noteBy", { name: authorName })}</span>
          <span className="inline-flex items-center gap-0.5 font-normal opacity-80">
            <Lock className="h-2.5 w-2.5" />
            {t("onlyTeam")}
          </span>
          {canDelete && (
            <button
              type="button"
              onClick={() => void remove()}
              disabled={deleting}
              aria-label={t("delete")}
              title={t("delete")}
              className="ml-auto rounded p-0.5 opacity-0 transition-opacity hover:bg-amber-200/60 focus-visible:opacity-100 group-hover:opacity-100 dark:hover:bg-amber-800/40"
            >
              {deleting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
            </button>
          )}
        </div>
        <p className="whitespace-pre-wrap break-words leading-snug">
          {parts.map((p, i) =>
            p.mention ? (
              <span key={i} className="rounded bg-amber-200/80 px-0.5 font-medium dark:bg-amber-700/50">
                {p.text}
              </span>
            ) : (
              <span key={i}>{p.text}</span>
            ),
          )}
        </p>
        <p className="mt-1 text-right text-[10px] opacity-70">
          {format(new Date(note.created_at), "p", { locale: dateLocale })}
        </p>
      </div>
    </div>
  );
}

/**
 * Write a note for teammates. Typing "@" lists teammates; picking one
 * mentions them and they get a notification.
 */
export function NoteComposer({
  conversationId,
  accountId,
  userId,
  members,
  onPosted,
  readOnly,
}: {
  conversationId: string;
  accountId: string | null;
  userId: string | undefined;
  members: Mentionable[];
  onPosted: (note: ConversationNote) => void;
  readOnly?: boolean;
}) {
  const t = useTranslations("Inbox.notes");
  const [text, setText] = useState("");
  const [caret, setCaret] = useState(0);
  const [saving, setSaving] = useState(false);
  const [hl, setHl] = useState({ query: "", index: 0 });
  const ref = useRef<HTMLTextAreaElement>(null);

  // Others first; mentioning yourself sends no notification.
  const pickable = useMemo(() => members.filter((m) => m.user_id !== userId), [members, userId]);
  const mention = activeMentionQuery(text, caret);
  const options = mention ? filterMentionables(pickable, mention.query) : [];
  const showPicker = options.length > 0;
  // The highlight resets whenever the typed query changes.
  const currentQuery = mention?.query ?? "";
  const highlight = hl.query === currentQuery ? hl.index : 0;
  const setHighlight = (fn: (i: number) => number) =>
    setHl({ query: currentQuery, index: fn(highlight) });

  function sync(el: HTMLTextAreaElement) {
    setCaret(el.selectionStart ?? el.value.length);
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }

  function pick(m: Mentionable) {
    if (!mention) return;
    const name = (m.full_name ?? "").trim();
    const before = text.slice(0, mention.start);
    const after = text.slice(caret);
    const next = `${before}@${name} ${after}`;
    const pos = before.length + name.length + 2;
    setText(next);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(pos, pos);
      sync(el);
    });
  }

  async function post() {
    const body = text.trim();
    if (!body || saving || !accountId || !userId) return;
    setSaving(true);
    const mentions = resolveMentions(body, pickable);
    const { data, error } = await createClient()
      .from("conversation_notes")
      .insert({
        account_id: accountId,
        conversation_id: conversationId,
        author_id: userId,
        body,
        mentions,
      })
      .select("*")
      .single();
    setSaving(false);
    if (error || !data) {
      toast.error(t("saveFailed"));
      return;
    }
    onPosted(data as ConversationNote);
    setText("");
    setCaret(0);
    if (ref.current) ref.current.style.height = "auto";
    if (mentions.length > 0) toast.success(t("mentionedToast", { count: mentions.length }));
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (showPicker) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlight((h) => (h + 1) % options.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlight((h) => (h - 1 + options.length) % options.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        pick(options[highlight] ?? options[0]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setCaret(-1);
        return;
      }
    }
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void post();
    }
  }

  return (
    <div className="border-t border-amber-300/60 bg-amber-50/80 px-3 py-2 dark:border-amber-500/20 dark:bg-amber-950/30">
      <div className="relative">
        {showPicker && (
          <ul
            role="listbox"
            aria-label={t("mentionList")}
            className="absolute bottom-full left-0 z-20 mb-1 w-64 overflow-hidden rounded-md border border-border bg-popover py-1 shadow-lg"
          >
            {options.map((m, i) => (
              <li key={m.user_id} role="option" aria-selected={i === highlight}>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(m);
                  }}
                  onMouseEnter={() => setHighlight(() => i)}
                  className={cn(
                    "flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-popover-foreground",
                    i === highlight && "bg-muted",
                  )}
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-muted text-[11px] font-medium">
                    {(m.full_name ?? "?").charAt(0).toUpperCase()}
                  </span>
                  <span className="truncate">{m.full_name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-end gap-2">
          <textarea
            ref={ref}
            value={text}
            rows={1}
            maxLength={NOTE_MAX_LENGTH}
            disabled={readOnly || saving}
            onChange={(e) => {
              setText(e.target.value);
              sync(e.target);
            }}
            onKeyUp={(e) => sync(e.currentTarget)}
            onClick={(e) => sync(e.currentTarget)}
            onKeyDown={onKeyDown}
            placeholder={readOnly ? t("readOnly") : t("placeholder")}
            aria-label={t("placeholder")}
            className="max-h-40 min-h-9 flex-1 resize-none rounded-md border border-amber-300/70 bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60 disabled:cursor-not-allowed disabled:opacity-60 dark:border-amber-500/30"
          />
          <button
            type="button"
            onClick={() => {
              const el = ref.current;
              if (!el) return;
              const pos = el.selectionStart ?? text.length;
              const needsSpace = pos > 0 && !/\s/.test(text[pos - 1]);
              const insert = needsSpace ? " @" : "@";
              const next = text.slice(0, pos) + insert + text.slice(pos);
              setText(next);
              requestAnimationFrame(() => {
                el.focus();
                el.setSelectionRange(pos + insert.length, pos + insert.length);
                sync(el);
              });
            }}
            disabled={readOnly || saving || pickable.length === 0}
            aria-label={t("mentionButton")}
            title={t("mentionButton")}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-amber-800 hover:bg-amber-200/60 disabled:opacity-40 dark:text-amber-300 dark:hover:bg-amber-800/40"
          >
            <AtSign className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void post()}
            disabled={readOnly || saving || !text.trim()}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-amber-500 px-3 text-sm font-medium text-amber-950 hover:bg-amber-400 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <StickyNote className="h-4 w-4" />}
            {t("add")}
          </button>
        </div>
        <p className="mt-1 flex items-center gap-1 text-[11px] text-amber-900/80 dark:text-amber-200/70">
          <Lock className="h-3 w-3" />
          {t("hint")}
        </p>
      </div>
    </div>
  );
}
