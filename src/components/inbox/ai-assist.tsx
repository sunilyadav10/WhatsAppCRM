"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown, CircleHelp, Languages, Loader2, Plus, RefreshCw, Sparkles, StickyNote, X } from "lucide-react";
import type { GuestBrief, GuestTone, LabelSuggestion } from "@/lib/ai/assist";
import { toast } from "sonner";
import { useCan } from "@/hooks/use-can";
import { cn } from "@/lib/utils";

type AssistKind = "summary" | "suggestions" | "labels";
type AssistResult = { brief?: GuestBrief; suggestions?: string[]; labels?: LabelSuggestion };

/**
 * Call /api/ai/assist and turn failures into one human message.
 * Returns null when the call failed (the toast has already been shown).
 */
function useAssist() {
  const t = useTranslations("Inbox.aiAssist");
  return useCallback(
    async (conversationId: string, kind: AssistKind): Promise<AssistResult | null> => {
      try {
        const res = await fetch("/api/ai/assist", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ conversation_id: conversationId, kind }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (data.code === "ai_not_configured") toast.error(t("notConfigured"));
          else if (data.code === "no_messages") toast.error(t("noMessages"));
          else toast.error(data.error ?? t("failed"));
          return null;
        }
        return data as AssistResult;
      } catch {
        toast.error(t("unreachable"));
        return null;
      }
    },
    [t],
  );
}

const TONE_STYLE: Record<GuestTone, string> = {
  positive: "bg-emerald-500",
  neutral: "bg-slate-400",
  concerned: "bg-amber-500",
  upset: "bg-red-500",
};

// ---- shared summary state ------------------------------------------
// The chips above the chat and the summary in the contact panel show the
// same brief, so it lives in one small store keyed by conversation. It is
// kept in memory only: nothing is saved, and a reload starts clean.

type BriefEntry = { brief: GuestBrief | null; loading: boolean };
const EMPTY_ENTRY: BriefEntry = { brief: null, loading: false };
const briefs = new Map<string, BriefEntry>();
const listeners = new Set<() => void>();

function setEntry(id: string, entry: BriefEntry) {
  briefs.set(id, entry);
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function useGuestBrief(conversationId: string | null) {
  const t = useTranslations("Inbox.aiAssist");
  const assist = useAssist();
  const entry = useSyncExternalStore(
    subscribe,
    () => (conversationId ? briefs.get(conversationId) ?? EMPTY_ENTRY : EMPTY_ENTRY),
    () => EMPTY_ENTRY,
  );

  const run = useCallback(async () => {
    if (!conversationId) return;
    const current = briefs.get(conversationId) ?? EMPTY_ENTRY;
    if (current.loading) return;
    setEntry(conversationId, { ...current, loading: true });
    const data = await assist(conversationId, "summary");
    const latest = briefs.get(conversationId) ?? EMPTY_ENTRY;
    if (data?.brief?.summary) {
      setEntry(conversationId, { brief: data.brief, loading: false });
    } else {
      if (data) toast.error(t("failed"));
      setEntry(conversationId, { ...latest, loading: false });
    }
  }, [assist, conversationId, t]);

  const clear = useCallback(() => {
    if (conversationId) setEntry(conversationId, EMPTY_ENTRY);
  }, [conversationId]);

  return { ...entry, run, clear };
}

const chip =
  "inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-foreground";
const iconButton =
  "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-60";

function SummaryButton({ loading, onClick }: { loading: boolean; onClick: () => void }) {
  const t = useTranslations("Inbox.aiAssist");
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      className="ai-cue inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs font-medium text-foreground disabled:opacity-70"
    >
      {loading ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" aria-hidden />
      ) : (
        <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden />
      )}
      {loading ? t("summarizing") : t("summarize")}
    </button>
  );
}

/** Summary text, requests and unanswered questions. */
function BriefDetails({ brief }: { brief: GuestBrief }) {
  const t = useTranslations("Inbox.aiAssist");
  return (
    <>
      <p className="whitespace-pre-line text-sm leading-relaxed text-foreground">{brief.summary}</p>
      {brief.requests.length > 0 && (
        <div className="mt-3">
          <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{t("requests")}</p>
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {brief.requests.map((r) => (
              <li key={r} className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-foreground">
                {r}
              </li>
            ))}
          </ul>
        </div>
      )}
      {brief.openQuestions.length > 0 && (
        <div className="mt-3">
          <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            {t("openQuestions")}
          </p>
          <ul className="mt-1 space-y-1">
            {brief.openQuestions.map((q) => (
              <li key={q} className="flex gap-2 text-sm text-foreground">
                <CircleHelp className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden />
                <span className="min-w-0">{q}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

/**
 * Slim bar above the chat. Before a summary exists it is one quiet
 * button; afterwards it shows only the quick-read chips (mood, intent,
 * language) so the chat keeps its space. The summary text itself lives in
 * the contact panel; when that panel is closed or the screen is too
 * narrow for it (`showText`), the bar can expand to show the text.
 */
export function AiSummaryBar({ conversationId, showText }: { conversationId: string; showText: boolean }) {
  const t = useTranslations("Inbox.aiAssist");
  const canSend = useCan("send-messages");
  const { brief, loading, run, clear } = useGuestBrief(conversationId);
  const [open, setOpen] = useState(false);

  // Viewers can't use AI (the route is agent+), so don't offer it.
  if (!canSend) return null;

  if (!brief) {
    return (
      <div className="flex justify-center border-b border-border/60 bg-card/60 px-4 py-1.5">
        <SummaryButton loading={loading} onClick={run} />
      </div>
    );
  }

  return (
    <section aria-label={t("summaryTitle")} className="rise-in shrink-0 border-b border-border bg-card px-4 py-1.5">
      <div className="flex items-center gap-2">
        <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto [scrollbar-width:none]">
          <h3 className="mr-1 hidden shrink-0 text-[11px] @lg/thread:block font-semibold uppercase tracking-wide text-foreground/80">
            {t("summaryTitle")}
          </h3>
          {brief.tone && (
            <span className={cn(chip, "shrink-0")}>
              <span className={cn("h-2 w-2 rounded-full", TONE_STYLE[brief.tone])} aria-hidden />
              {t(`tone.${brief.tone}`)}
            </span>
          )}
          {brief.intent && <span className={cn(chip, "shrink-0")}>{t(`intent.${brief.intent}`)}</span>}
          {brief.language && (
            <span className={cn(chip, "shrink-0")}>
              <Languages className="h-3 w-3 text-muted-foreground" aria-hidden />
              {brief.language}
            </span>
          )}
        </div>
        {showText && (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-label={open ? t("showLess") : t("showMore")}
            title={open ? t("showLess") : t("showMore")}
            className={iconButton}
          >
            <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
          </button>
        )}
        <button
          type="button"
          onClick={run}
          disabled={loading}
          aria-label={t("refreshSummary")}
          title={t("refreshSummary")}
          className={iconButton}
        >
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
        </button>
        <button type="button" onClick={clear} aria-label={t("hideSummary")} title={t("hideSummary")} className={iconButton}>
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      {showText && open && (
        <div className="mt-1.5 max-h-48 overflow-y-auto pb-1.5">
          <BriefDetails brief={brief} />
        </div>
      )}
    </section>
  );
}

/**
 * The summary text in the contact panel, below Notes. Shares its state
 * with the bar above the chat, so asking from either place fills both.
 */
export function AiSummaryPanel({ conversationId }: { conversationId: string | null }) {
  const t = useTranslations("Inbox.aiAssist");
  const canSend = useCan("send-messages");
  const { brief, loading, run } = useGuestBrief(conversationId);

  if (!canSend || !conversationId) return null;

  return (
    <section aria-label={t("summaryTitle")} className="mt-4 border-t border-border pt-4">
      <div className="flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
        <Sparkles className="h-3 w-3 text-primary" aria-hidden />
        <span className="flex-1">{t("summaryTitle")}</span>
        {brief && (
          <button
            type="button"
            onClick={run}
            disabled={loading}
            aria-label={t("refreshSummary")}
            title={t("refreshSummary")}
            className="-my-1 inline-flex h-6 w-6 items-center justify-center rounded-md hover:bg-muted hover:text-foreground disabled:opacity-60"
          >
            <RefreshCw className={cn("h-3 w-3", loading && "animate-spin")} />
          </button>
        )}
      </div>
      <div className="mt-2">
        {brief ? (
          <div className="rise-in rounded-lg border border-border bg-background px-3 py-2.5">
            <BriefDetails brief={brief} />
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-border px-3 py-3 text-center">
            <p className="mb-2 text-xs text-muted-foreground">{t("panelHint")}</p>
            <SummaryButton loading={loading} onClick={run} />
          </div>
        )}
      </div>
    </section>
  );
}

/**
 * Suggested replies above the composer. Starts as one small button so it
 * costs nothing until asked; then shows up to three chips. Choosing one
 * only fills the composer, so the agent always reviews before sending.
 * Key it by conversation id so a new thread starts clean.
 */
export function AiReplySuggestions({
  conversationId,
  disabled,
  onPick,
}: {
  conversationId: string;
  disabled?: boolean;
  onPick: (text: string) => void;
}) {
  const t = useTranslations("Inbox.aiAssist");
  const assist = useAssist();
  const [items, setItems] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(false);

  const run = useCallback(async () => {
    if (loading) return;
    setLoading(true);
    const data = await assist(conversationId, "suggestions");
    setLoading(false);
    if (data) {
      if (data.suggestions?.length) setItems(data.suggestions);
      else toast.error(t("failed"));
    }
  }, [assist, conversationId, loading, t]);

  if (disabled) return null;

  return (
    <div
      role="group"
      aria-label={t("suggestionsLabel")}
      className="mb-2 flex items-center gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none]"
    >
      {items ? (
        <>
          {items.map((s, i) => (
            <button
              key={`${i}-${s}`}
              type="button"
              onClick={() => onPick(s)}
              title={t("useSuggestion")}
              style={{ animationDelay: `${i * 60}ms` }}
              className="rise-in max-w-[22rem] shrink-0 truncate rounded-full border border-border bg-background px-3 py-1.5 text-xs text-foreground transition-colors hover:border-primary/40 hover:bg-primary/5"
            >
              {s}
            </button>
          ))}
          <button
            type="button"
            onClick={run}
            disabled={loading}
            aria-label={t("moreSuggestions")}
            title={t("moreSuggestions")}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-60"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
          </button>
          <button
            type="button"
            onClick={() => setItems(null)}
            aria-label={t("dismissSuggestions")}
            title={t("dismissSuggestions")}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={run}
          disabled={loading}
          className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-dashed border-border px-3 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground disabled:opacity-70"
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" aria-hidden />
          ) : (
            <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden />
          )}
          {loading ? t("suggesting") : t("suggestReplies")}
        </button>
      )}
    </div>
  );
}

/**
 * Suggested tags and a note in the contact panel. AI picks only from the
 * account's existing tags; clicking a tag adds it, and the note only
 * fills the note box so the agent can edit it before saving. Key it by
 * conversation id so a new thread starts clean.
 */
export function AiLabelSuggestions({
  conversationId,
  assignedTagNames,
  onAddTag,
  onUseNote,
  busy,
}: {
  conversationId: string;
  assignedTagNames: string[];
  onAddTag: (name: string) => void;
  onUseNote: (note: string) => void;
  busy?: boolean;
}) {
  const t = useTranslations("Inbox.aiAssist");
  const assist = useAssist();
  const [result, setResult] = useState<LabelSuggestion | null>(null);
  const [loading, setLoading] = useState(false);

  const run = useCallback(async () => {
    if (loading) return;
    setLoading(true);
    const data = await assist(conversationId, "labels");
    setLoading(false);
    if (data?.labels) setResult(data.labels);
  }, [assist, conversationId, loading]);

  const assigned = new Set(assignedTagNames.map((n) => n.toLowerCase()));
  const newTags = result ? result.tags.filter((n) => !assigned.has(n.toLowerCase())) : [];
  const nothing = result && newTags.length === 0 && !result.note;

  if (!result) {
    return (
      <button
        type="button"
        onClick={run}
        disabled={loading}
        className="mt-2 inline-flex h-7 items-center gap-1.5 rounded-full border border-dashed border-border px-3 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground disabled:opacity-70"
      >
        {loading ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" aria-hidden />
        ) : (
          <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden />
        )}
        {loading ? t("suggesting") : t("suggestLabels")}
      </button>
    );
  }

  return (
    <div className="rise-in mt-2 rounded-lg border border-border bg-background px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        <Sparkles className="h-3 w-3 text-primary" aria-hidden />
        <span className="flex-1">{t("labelsTitle")}</span>
        <button
          type="button"
          onClick={run}
          disabled={loading}
          aria-label={t("refreshLabels")}
          title={t("refreshLabels")}
          className="-my-1 inline-flex h-5 w-5 items-center justify-center rounded hover:bg-muted hover:text-foreground disabled:opacity-60"
        >
          <RefreshCw className={cn("h-3 w-3", loading && "animate-spin")} />
        </button>
        <button
          type="button"
          onClick={() => setResult(null)}
          aria-label={t("dismissSuggestions")}
          title={t("dismissSuggestions")}
          className="-my-1 inline-flex h-5 w-5 items-center justify-center rounded hover:bg-muted hover:text-foreground"
        >
          <X className="h-3 w-3" />
        </button>
      </div>
      {nothing && <p className="mt-1.5 text-xs text-muted-foreground">{t("noLabels")}</p>}
      {newTags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {newTags.map((name) => (
            <button
              key={name}
              type="button"
              disabled={busy}
              onClick={() => onAddTag(name)}
              title={t("addTag", { tag: name })}
              aria-label={t("addTag", { tag: name })}
              className="inline-flex items-center gap-1 rounded-full border border-dashed border-primary/40 px-2 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:bg-primary/5 disabled:opacity-60"
            >
              <Plus className="h-3 w-3 text-primary" aria-hidden />
              {name}
            </button>
          ))}
        </div>
      )}
      {result.note && (
        <button
          type="button"
          onClick={() => onUseNote(result.note as string)}
          title={t("useNote")}
          className="mt-2 flex w-full items-start gap-2 rounded-md bg-muted px-2.5 py-2 text-left text-xs text-foreground transition-colors hover:bg-primary/5"
        >
          <StickyNote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1">{result.note}</span>
        </button>
      )}
    </div>
  );
}
