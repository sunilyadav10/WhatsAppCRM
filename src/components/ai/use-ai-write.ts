"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

export type AiWriteRequest =
  | { kind: "translate"; text: string; target_language?: string; conversation_id?: string }
  | { kind: "template"; brief: string; category: string; language: string };

export type AiWriteResult = {
  text?: string;
  language?: string | null;
  body?: string;
  samples?: string[];
  category?: string;
};

/**
 * Call /api/ai/write and turn failures into one human message. Returns
 * null when the call failed; the toast has already been shown.
 */
export function useAiWrite() {
  const t = useTranslations("Inbox.aiAssist");
  return useCallback(
    async (req: AiWriteRequest): Promise<AiWriteResult | null> => {
      try {
        const res = await fetch("/api/ai/write", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(req),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (data.code === "ai_not_configured") toast.error(t("notConfigured"));
          else if (data.code === "language_unknown") toast.error(t("languageUnknown"));
          else toast.error(data.error ?? t("failed"));
          return null;
        }
        return data as AiWriteResult;
      } catch {
        toast.error(t("unreachable"));
        return null;
      }
    },
    [t],
  );
}

/** English name of a UI locale ("pt" becomes "Portuguese"), for prompts. */
export function languageNameForLocale(locale: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(locale) ?? "English";
  } catch {
    return "English";
  }
}
