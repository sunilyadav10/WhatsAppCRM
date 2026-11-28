"use client";

import { useCallback, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowRight, CircleHelp, Languages, Loader2, RefreshCw, Sparkles, X } from "lucide-react";
import type { GuestBrief, GuestTone } from "@/lib/ai/assist";
import { toast } from "sonner";
import { useCan } from "@/hooks/use-can";
import { cn } from "@/lib/utils";

type AssistKind = "summary" | "suggestions";
type AssistResult = { brief?: GuestBrief; suggestions?: string[] };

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

/**
 * On-demand guest summary at the top of the thread. Collapsed it is a
 * single quiet button; once asked for, it shows the guest's tone and
 * intent, the stay details mentioned so far, requests, unanswered
 * questions and a suggested next step. Remount per conversation (key it
 * by id) so a summary never leaks across threads.
 */
export function AiSummaryBar({ conversationId }: { conversationId: string }) {
  const t = useTranslations("Inbox.aiAssist");
  const canSend = useCan("send-messages");
  const assist = useAssist();
  const [brief, setBrief] = useState<GuestBrief | null>(null);
  const [loading, setLoading] = useState(false);

  const run = useCallback(async () => {
    if (loading) return;
    setLoading(true);
    const data = await assist(conversationId, "summary");
    setLoading(false);
    if (data) {
      if (data.brief?.summary) setBrief(data.brief);
      else toast.error(t("failed"));
    }
  }, [assist, conversationId, loading, t]);

  // Viewers can't use AI (the route is agent+), so don't offer it.
  if (!canSend) return null;

  if (!brief) {
    return (
      <div className="flex justify-center border-b border-border/60 bg-card/60 px-4 py-1.5">
        <button
          type="button"
          onClick={run}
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
      </div>
    );
  }

  const facts: Array<[string, string | null]> = [
    [t("checkIn"), brief.checkIn],
    [t("checkOut"), brief.checkOut],
    [t("room"), brief.roomType],
    [t("guests"), brief.guests],
  ];
  const shownFacts = facts.filter((f): f is [string, string] => Boolean(f[1]));

  return (
    <section
      aria-label={t("summaryTitle")}
      className="rise-in max-h-[45%] shrink-0 overflow-y-auto border-b border-border bg-card px-4 py-3"
    >
      {/* Header: title, the quick-read chips, actions. */}
      <div className="flex items-start gap-2">
        <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1.5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground/80">
            {t("summaryTitle")}
          </h3>
          {brief.tone && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-foreground">
              <span className={cn("h-2 w-2 rounded-full", TONE_STYLE[brief.tone])} aria-hidden />
              {t(`tone.${brief.tone}`)}
            </span>
          )}
          {brief.intent && (
            <span className="inline-flex items-center rounded-full border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-foreground">
              {t(`intent.${brief.intent}`)}
            </span>
          )}
          {brief.language && (
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-foreground">
              <Languages className="h-3 w-3 text-muted-foreground" aria-hidden />
              {brief.language}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={run}
            disabled={loading}
            aria-label={t("refreshSummary")}
            title={t("refreshSummary")}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-60"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
          </button>
          <button
            type="button"
            onClick={() => setBrief(null)}
            aria-label={t("hideSummary")}
            title={t("hideSummary")}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-foreground">{brief.summary}</p>

      {shownFacts.length > 0 && (
        <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {shownFacts.map(([label, value]) => (
            <div key={label} className="min-w-0 rounded-lg border border-border bg-background px-2.5 py-1.5">
              <dt className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
              <dd className="truncate text-sm font-medium text-foreground" title={value}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {(brief.specialRequests.length > 0 || brief.openQuestions.length > 0) && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {brief.specialRequests.length > 0 && (
            <div>
              <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                {t("requests")}
              </p>
              <ul className="mt-1 flex flex-wrap gap-1.5">
                {brief.specialRequests.map((r) => (
                  <li
                    key={r}
                    className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-foreground"
                  >
                    {r}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {brief.openQuestions.length > 0 && (
            <div>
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
        </div>
      )}

      {brief.nextStep && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-primary/25 bg-primary/[0.06] px-3 py-2">
          <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
          <p className="text-sm text-foreground">
            <span className="font-semibold">{t("nextStep")}: </span>
            {brief.nextStep}
          </p>
        </div>
      )}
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
