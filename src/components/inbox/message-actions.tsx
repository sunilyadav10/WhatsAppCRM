"use client";

import { useRef, useState, type ReactNode } from "react";
import { CornerUpLeft, Copy, Languages, Loader2, SmilePlus, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { shouldOpenTouchToolbar } from "@/lib/inbox/context-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { Message } from "@/types";
import { useLocale, useTranslations } from "next-intl";
import { useCan } from "@/hooks/use-can";
import { languageNameForLocale, useAiWrite } from "@/components/ai/use-ai-write";

// WhatsApp's own quick-reaction bar starts with these six. Picking the same
// set keeps the affordance familiar without pulling in a 300KB emoji library.
const QUICK_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

interface MessageActionsProps {
  message: Message;
  onReply: () => void;
  onReact: (emoji: string) => void;
  children: ReactNode;
}

/**
 * Hover/long-press toolbar wrapper around a `<MessageBubble>`. The bubble
 * itself stays a pure presenter — this component owns the action surface so
 * the bubble's render path is unaffected when the toolbar isn't visible.
 */
export function MessageActions({
  message,
  onReply,
  onReact,
  children,
}: MessageActionsProps) {
  const t = useTranslations("Inbox.actions");

  // Touch devices have no hover. Long-press fires `contextmenu`; we capture
  // it, suppress the native menu, and pin the toolbar open until the user
  // interacts elsewhere.
  const [touchOpen, setTouchOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const lastPointerType = useRef<string | null>(null);
  const locale = useLocale();
  const canUseAi = useCan("send-messages");
  const aiWrite = useAiWrite();
  const [translation, setTranslation] = useState<{ text: string; language: string } | null>(null);
  const [translating, setTranslating] = useState(false);

  const isAgent =
    message.sender_type === "agent" || message.sender_type === "bot";

  const handleContextMenu = (e: React.MouseEvent) => {
    const target = e.target instanceof Element ? e.target : null;
    const openToolbar = shouldOpenTouchToolbar({
      pointerType: lastPointerType.current,
      coarsePointer: window.matchMedia("(hover: none) and (pointer: coarse)").matches,
      onLink: Boolean(target?.closest("a[href]")),
    });
    if (!openToolbar) return;
    e.preventDefault();
    setTouchOpen(true);
  };

  const handleCopy = async () => {
    const text = message.content_text ?? "";
    if (!text) {
      toast.error(t("nothingToCopy"));
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("copied"));
    } catch {
      toast.error(t("copyFailed"));
    }
    setTouchOpen(false);
  };

  const handlePickEmoji = (emoji: string) => {
    onReact(emoji);
    setPickerOpen(false);
    setTouchOpen(false);
  };

  // Translate a customer's message into the agent's language. Shown
  // under the bubble only; nothing is saved.
  const canTranslate = !isAgent && canUseAi && Boolean(message.content_text?.trim());
  const handleTranslate = async () => {
    setTouchOpen(false);
    if (translating || !message.content_text) return;
    const language = languageNameForLocale(locale);
    setTranslating(true);
    const data = await aiWrite({ kind: "translate", text: message.content_text, target_language: language });
    setTranslating(false);
    if (data?.text) setTranslation({ text: data.text, language });
  };

  const handleReply = () => {
    onReply();
    setTouchOpen(false);
  };

  // Row alignment lives here (not in MessageBubble) so the `group/actions`
  // hover region matches the bubble's content width — hovering empty space
  // in the row no longer reveals the toolbar.
  return (
    <div
      className={cn(
        "flex w-full",
        isAgent ? "justify-end" : "justify-start",
      )}
      onPointerDown={(e) => {
        lastPointerType.current = e.pointerType;
      }}
      onContextMenu={handleContextMenu}
      onBlur={() => setTouchOpen(false)}
    >
      {/* `min-w-0` lets this flex child actually respect the 75% cap.
       *  Default `min-width: auto` lets content (a long quote preview,
       *  an unbroken URL) push past the cap and shove the row past
       *  100%, which used to bleed across into the contact-sidebar
       *  area. See issue #165. */}
      <div className="group/actions relative min-w-0 max-w-[75%]">
        {children}
        {translation && (
          <div className="rise-in mt-1 rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground">
            <div className="mb-1 flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              <Languages className="h-3 w-3" aria-hidden />
              <span className="flex-1">{t("translatedTo", { language: translation.language })}</span>
              <button
                type="button"
                onClick={() => setTranslation(null)}
                aria-label={t("hideTranslation")}
                title={t("hideTranslation")}
                className="-my-1 inline-flex h-5 w-5 items-center justify-center rounded hover:bg-muted hover:text-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
            <p className="whitespace-pre-wrap break-words">{translation.text}</p>
          </div>
        )}
      <div
        data-touch-open={touchOpen || pickerOpen ? "true" : undefined}
        className={cn(
          "absolute -top-3 z-10 flex h-7 items-center gap-0.5 rounded-full border border-border bg-popover/95 px-1 shadow-md backdrop-blur-sm transition-opacity",
          "opacity-0 group-hover/actions:opacity-100 group-focus-within/actions:opacity-100",
          "data-[touch-open=true]:opacity-100",
          isAgent ? "right-3" : "left-3",
        )}
      >
        <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
          <PopoverTrigger
            className="flex h-5 w-5 items-center justify-center rounded-full text-popover-foreground hover:bg-muted hover:text-foreground"
            aria-label={t("react")}
          >
            <SmilePlus className="h-3.5 w-3.5" />
          </PopoverTrigger>
          <PopoverContent
            className="flex w-auto flex-row gap-1 p-1.5"
            sideOffset={6}
          >
            {QUICK_EMOJIS.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => handlePickEmoji(e)}
                className="flex h-8 w-8 items-center justify-center rounded-full text-lg leading-none transition-transform hover:scale-125 hover:bg-muted"
                aria-label={t("reactWith", { emoji: e })}
              >
                {e}
              </button>
            ))}
          </PopoverContent>
        </Popover>
        <button
          type="button"
          onClick={handleReply}
          className="flex h-5 w-5 items-center justify-center rounded-full text-popover-foreground hover:bg-muted hover:text-foreground"
          aria-label={t("reply")}
        >
          <CornerUpLeft className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={handleCopy}
          className="flex h-5 w-5 items-center justify-center rounded-full text-popover-foreground hover:bg-muted hover:text-foreground"
          aria-label={t("copyText")}
        >
          <Copy className="h-3.5 w-3.5" />
        </button>
        {canTranslate && (
          <button
            type="button"
            onClick={() => void handleTranslate()}
            disabled={translating}
            className="flex h-5 w-5 items-center justify-center rounded-full text-popover-foreground hover:bg-muted hover:text-foreground disabled:opacity-60"
            aria-label={translating ? t("translating") : t("translate")}
            title={translating ? t("translating") : t("translate")}
          >
            {translating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Languages className="h-3.5 w-3.5" />}
          </button>
        )}
      </div>
      </div>
    </div>
  );
}
