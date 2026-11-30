"use client";

import { cn } from "@/lib/utils";
import type {
  Message,
  MessageReaction,
  MessageTemplate,
  TemplateButton,
} from "@/types";
import {
  Clock,
  Check,
  CheckCheck,
  XCircle,
  MapPin,
  LayoutTemplate,
  CornerDownLeft,
  Sparkles,
  Reply,
  ExternalLink,
  Phone,
  Copy,
  type LucideIcon,
} from "lucide-react";
import { format } from "date-fns";
import { ReplyQuote } from "./reply-quote";
import { MessageReactions } from "./message-reactions";
import { LinkifyText } from "@/lib/inbox/linkify-text";
import {
  MediaAudioBubble,
  MediaDocumentBubble,
  MediaImageBubble,
  MediaUnavailable,
  MediaVideoBubble,
} from "./message-media";
import { InteractivePreview } from "@/components/interactive/interactive-preview";
import {
  templateMessageView,
  type TemplateMessageHeader,
} from "@/lib/whatsapp/template-message-view";
import { useTranslations } from "next-intl";

interface MessageBubbleProps {
  message: Message;
  template?: MessageTemplate | null;
  /** Pre-computed quote info for messages that reply to another. */
  reply?: { authorLabel: string; preview: string } | null;
  reactions?: MessageReaction[];
  onToggleReaction?: (emoji: string) => void;
  /**
   * Opens the thread's media viewer on this message. Only images and videos
   * call it; omitted when the parent renders no viewer, in which case media
   * stays inline and non-clickable.
   */
  onOpenMedia?: (messageId: string) => void;
  /**
   * Draw the small tail on this bubble. The thread passes false for the
   * second and later messages in a run from the same side, so a burst of
   * messages reads as one block, as it does on WhatsApp.
   */
  tail?: boolean;
}

/**
 * "[title] — [details]" for a failed message, or null when the row
 * predates migration 042 / Meta sent no reason. Shared by the status
 * icon's tooltip and the line under the bubble.
 */
/** InteractivePreview with the empty-state labels in the UI language. */
function LocalizedInteractivePreview({
  payload,
}: {
  payload: NonNullable<Message["interactive_payload"]>;
}) {
  const t = useTranslations("Interactive");
  return (
    <InteractivePreview
      payload={payload}
      labels={{
        body: t("previewBody"),
        button: t("previewButton"),
        menu: t("previewMenu"),
      }}
    />
  );
}

const TEMPLATE_BUTTON_ICONS: Record<TemplateButton["type"], LucideIcon> = {
  QUICK_REPLY: Reply,
  URL: ExternalLink,
  PHONE_NUMBER: Phone,
  COPY_CODE: Copy,
};

function TemplateHeader({
  header,
  message,
  t,
}: {
  header: TemplateMessageHeader;
  message: Message;
  t: ReturnType<typeof useTranslations>;
}) {
  if (header.type === "text") {
    return (
      <p className="mt-1 break-words text-sm font-semibold">{header.text}</p>
    );
  }
  if (!header.url) {
    const label =
      header.type === "image"
        ? t("photo")
        : header.type === "video"
          ? t("video")
          : t("document");
    return (
      <div className="mt-1">
        <MediaUnavailable label={label} t={t} />
      </div>
    );
  }
  const media = { ...message, media_url: header.url };
  return (
    <div className="mt-1">
      {header.type === "image" ? (
        <MediaImageBubble message={media} t={t} />
      ) : header.type === "video" ? (
        <MediaVideoBubble message={media} t={t} />
      ) : (
        <MediaDocumentBubble message={media} t={t} />
      )}
    </div>
  );
}

function failureReason(message: Message): string | null {
  if (message.status !== "failed" || !message.error_title) return null;
  return message.error_details
    ? `${message.error_title} — ${message.error_details}`
    : message.error_title;
}

function StatusIcon({
  status,
  title,
}: {
  status: Message["status"];
  /** Tooltip for the failed state — Meta's reason, when we have one. */
  title?: string | null;
}) {
  switch (status) {
    case "sending":
      return <Clock className="h-3.5 w-3.5 text-chat-out-meta" aria-label="Sending" />;
    case "sent":
      return <Check className="h-3.5 w-3.5 text-chat-out-meta" aria-label="Sent" />;
    case "delivered":
      return <CheckCheck className="h-3.5 w-3.5 text-chat-out-meta" aria-label="Delivered" />;
    case "read":
      return <CheckCheck className="h-3.5 w-3.5 text-chat-read" aria-label="Read" />;
    case "failed":
      return (
        <span className="inline-flex" title={title ?? undefined}>
          <XCircle className="h-3.5 w-3.5 text-destructive" aria-label="Not delivered" />
        </span>
      );
    default:
      return null;
  }
}

function MessageContent({
  message,
  template,
  t,
  isAgent,
  onOpenMedia,
  trailing,
}: {
  message: Message;
  template: MessageTemplate | null;
  t: ReturnType<typeof useTranslations>;
  /** Outbound bubbles sit on the primary fill — badges must invert. */
  isAgent: boolean;
  onOpenMedia?: (messageId: string) => void;
  /** Invisible inline space that reserves room for the time and ticks
   *  on the last line, so they can sit beside short text. */
  trailing?: React.ReactNode;
}) {
  // Passed to the media bubbles as a no-arg callback; `undefined` when the
  // parent wired up no viewer, which is what makes them non-clickable.
  const openMedia = onOpenMedia ? () => onOpenMedia(message.id) : undefined;

  switch (message.content_type) {
    case "text":
      return (
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
          <LinkifyText text={message.content_text ?? ""} isAgent={isAgent} />
          {trailing}
        </p>
      );

    case "image":
      return (
        <div>
          {message.media_url ? (
            <MediaImageBubble message={message} onOpen={openMedia} t={t} />
          ) : (
            <MediaUnavailable label={t("photo")} t={t} />
          )}
          {message.content_text && (
            <p className="mt-1 whitespace-pre-wrap break-words text-sm">
              <LinkifyText text={message.content_text} isAgent={isAgent} />
            </p>
          )}
        </div>
      );

    case "video":
      return (
        <div>
          {message.media_url ? (
            <MediaVideoBubble message={message} onOpen={openMedia} t={t} />
          ) : (
            <MediaUnavailable label={t("video")} t={t} />
          )}
          {message.content_text && (
            <p className="mt-1 whitespace-pre-wrap break-words text-sm">
              <LinkifyText text={message.content_text} isAgent={isAgent} />
            </p>
          )}
        </div>
      );

    case "audio":
      return (
        <div>
          {message.media_url ? (
            <MediaAudioBubble message={message} t={t} />
          ) : (
            <MediaUnavailable label={t("audio")} t={t} />
          )}
        </div>
      );

    case "document":
      if (!message.media_url) {
        return <MediaUnavailable label={message.content_text || t("document")} t={t} />;
      }
      return <MediaDocumentBubble message={message} t={t} />;

    case "template": {
      // Both bubble fills are light tints (or dark slates), so the chip
      // uses the chat accent on a faint wash of itself in either
      // direction. Falls back to the template's name when we have no
      // stored body (legacy rows sent before issue #483 was fixed).
      const view = templateMessageView(message, template);
      return (
        <div>
          <span
            className={cn(
              "mb-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium",
              "bg-chat-accent/12 text-chat-accent",
            )}
          >
            <LayoutTemplate className="h-3 w-3" />
            {t("template")}
          </span>
          {view.header && (
            <TemplateHeader header={view.header} message={message} t={t} />
          )}
          {message.content_text ? (
            <p className="mt-1 whitespace-pre-wrap break-words text-sm">
              <LinkifyText text={message.content_text} isAgent={isAgent} />
            </p>
          ) : (
            message.template_name && (
              <p className="mt-1 break-words text-sm italic opacity-80">
                {message.template_name}
              </p>
            )
          )}
          {view.footer && (
            <p
              className={cn(
                "mt-1 break-words text-[11px]",
                isAgent ? "text-chat-out-meta" : "text-chat-in-meta",
              )}
            >
              {view.footer}
            </p>
          )}
          {view.buttons.length > 0 && (
            <div
              className={cn(
                "mt-2 flex flex-col border-t",
                isAgent ? "border-chat-out-meta/25" : "border-border",
              )}
            >
              {view.buttons.map((button, i) => {
                const Icon = TEMPLATE_BUTTON_ICONS[button.type];
                return (
                  <span
                    key={i}
                    className={cn(
                      "flex items-center justify-center gap-1.5 border-t py-1.5 text-sm font-medium first:border-t-0",
                      isAgent
                        ? "border-chat-out-meta/25 text-chat-accent"
                        : "border-border text-chat-accent",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{button.text}</span>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    case "location":
      return (
        <div className="flex items-center gap-2 text-sm">
          <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span>{message.content_text || t("locationShared")}</span>
        </div>
      );

    case "interactive": {
      // Three cases share content_type='interactive':
      //  - OUTBOUND with payload (composer / automation / Flow send after
      //    migration 035): render the buttons/list as they appear on the phone.
      //  - INBOUND tap (customer chose an option, sender_type='customer'):
      //    no payload; show the tapped option's title with a reply affordance
      //    so agents can tell it's a tap, not the customer typing.
      //  - OUTBOUND with NO payload (legacy bot/Flow sends from before
      //    migration 035 backfilled the column): show the body text plainly —
      //    it is our own message, NOT a customer tap.
      if (message.interactive_payload) {
        return <LocalizedInteractivePreview payload={message.interactive_payload} />;
      }
      if (message.sender_type === "customer") {
        return (
          <div className="flex flex-col gap-0.5">
            <span className="inline-flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-chat-in-meta">
              <CornerDownLeft className="h-3 w-3" />
              {t("buttonReply")}
            </span>
            <p className="whitespace-pre-wrap break-words text-sm">
              <LinkifyText
                text={message.content_text || t("interactiveReply")}
                isAgent={isAgent}
              />
            </p>
          </div>
        );
      }
      return (
        <p className="whitespace-pre-wrap break-words text-sm">
          <LinkifyText
            text={message.content_text || t("interactiveReply")}
            isAgent={isAgent}
          />
        </p>
      );
    }

    default:
      return (
        <p className="whitespace-pre-wrap break-words text-sm">
          <LinkifyText
            text={message.content_text || t("unsupported")}
            isAgent={isAgent}
          />
        </p>
      );
  }
}

export function MessageBubble({
  message,
  template = null,
  reply,
  reactions,
  onToggleReaction,
  onOpenMedia,
  tail = true,
}: MessageBubbleProps) {
  const t = useTranslations("Inbox.bubble");

  const isAgent = message.sender_type === "agent" || message.sender_type === "bot";
  const time = format(new Date(message.created_at), "HH:mm");
  const failure = isAgent ? failureReason(message) : null;
  // Plain text gets the WhatsApp layout: time and ticks tucked into the
  // bottom-right corner, beside the last line when it fits. Everything
  // else (media, templates, interactive) keeps them on their own row.
  const inlineMeta = message.content_type === "text";

  const meta = (
    <span
      className={cn(
        "flex items-center gap-1 leading-none",
        inlineMeta ? "absolute bottom-1.5 right-2.5" : "mt-1 justify-end",
      )}
    >
      {/* AI badge — only on replies the auto-reply bot generated, so
          agents can tell an AI reply from their own or a Flow's. */}
      {message.ai_generated && (
        <span
          className="inline-flex items-center gap-0.5 rounded-full bg-chat-accent/12 px-1.5 py-0.5 text-[9px] font-semibold uppercase leading-none tracking-wide text-chat-accent"
          title={t("aiBadgeTitle")}
        >
          <Sparkles className="h-2.5 w-2.5" />
          {t("aiBadge")}
        </span>
      )}
      <span
        className={cn(
          "text-[11px] tabular-nums",
          isAgent ? "text-chat-out-meta" : "text-chat-in-meta",
        )}
      >
        {time}
      </span>
      {isAgent && <StatusIcon status={message.status} title={failure} />}
    </span>
  );

  // Width of the meta cluster above, reserved at the end of the text.
  const spacerRem = 2.75 + (isAgent ? 1.25 : 0) + (message.ai_generated ? 2.5 : 0);
  const trailing = inlineMeta ? (
    <span
      aria-hidden
      className="inline-block h-3"
      style={{ width: `${spacerRem}rem` }}
    />
  ) : undefined;

  // Row alignment + width cap are owned by <MessageActions> so its hover
  // group matches the bubble's content area, not the full row.
  return (
    <div
      className={cn(
        "flex flex-col",
        isAgent ? "items-end" : "items-start",
      )}
    >
      <div
        className={cn(
          "chat-bubble relative rounded-xl px-2.5 pt-1.5",
          inlineMeta ? "pb-1.5" : "pb-1",
          isAgent
            ? "bg-chat-out text-chat-out-foreground"
            : "bg-chat-in text-chat-in-foreground",
          tail && (isAgent ? "chat-tail-out rounded-tr-none" : "chat-tail-in rounded-tl-none"),
        )}
      >
        {reply && (
          <ReplyQuote
            authorLabel={reply.authorLabel}
            preview={reply.preview}
          />
        )}
        <MessageContent
          message={message}
          template={template}
          t={t}
          isAgent={isAgent}
          onOpenMedia={onOpenMedia}
          trailing={trailing}
        />
        {meta}
      </div>
      {failure && (
        <p
          className="mt-0.5 px-1 text-[10px] leading-tight text-muted-foreground"
          title={failure}
        >
          {t("notDelivered")}: {failure}
        </p>
      )}
      {reactions && reactions.length > 0 && onToggleReaction && (
        <MessageReactions
          reactions={reactions}
          onToggle={onToggleReaction}
        />
      )}
    </div>
  );
}
