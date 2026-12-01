import type { Conversation, ConversationStatus } from "@/types";
import { isSnoozed } from "./snooze";

export const INBOX_FILTERS = [
  "all",
  "unread",
  "waiting",
  "overdue",
  "unassigned",
  "expiring",
  "open",
  "pending",
  "closed",
  "snoozed",
] as const;

export type InboxFilter = (typeof INBOX_FILTERS)[number];

const WINDOW_MS = 24 * 60 * 60 * 1000;
const EXPIRING_WITHIN_MS = 2 * 60 * 60 * 1000;

export function parseInboxFilter(raw: string | null | undefined): InboxFilter {
  return (INBOX_FILTERS as readonly string[]).includes(raw ?? "")
    ? (raw as InboxFilter)
    : "all";
}

export function isAwaitingReply(c: Conversation): boolean {
  if (c.status === "closed" || !c.last_inbound_at) return false;
  if (!c.last_reply_at) return true;
  return new Date(c.last_reply_at).getTime() < new Date(c.last_inbound_at).getTime();
}

export function isWindowClosing(c: Conversation, now: number): boolean {
  if (!isAwaitingReply(c) || !c.last_inbound_at) return false;
  const closesAt = new Date(c.last_inbound_at).getTime() + WINDOW_MS;
  return closesAt > now && closesAt - now <= EXPIRING_WITHIN_MS;
}

function byOldestInbound(a: Conversation, b: Conversation): number {
  return (a.last_inbound_at ?? "").localeCompare(b.last_inbound_at ?? "");
}

function isOverdueAt(c: Conversation, targetMinutes: number, now: number): boolean {
  if (!isAwaitingReply(c) || !c.last_inbound_at) return false;
  const waited = now - new Date(c.last_inbound_at).getTime();
  return waited >= Math.max(1, targetMinutes) * 60_000;
}

/**
 * Snoozed chats stay out of every view except "Snoozed" until their
 * time comes or the customer writes again.
 */
export function applyInboxFilter(
  conversations: Conversation[],
  filter: InboxFilter,
  now: number,
  replyTargetMinutes = 5,
): Conversation[] {
  if (filter === "snoozed") {
    return conversations
      .filter((c) => isSnoozed(c, now))
      .sort((a, b) => (a.snoozed_until ?? "").localeCompare(b.snoozed_until ?? ""));
  }
  // Keep the same array when nothing is snoozed (callers memoise on it).
  if (conversations.some((c) => isSnoozed(c, now))) {
    conversations = conversations.filter((c) => !isSnoozed(c, now));
  }
  switch (filter) {
    case "all":
      return conversations;
    case "overdue":
      return conversations
        .filter((c) => isOverdueAt(c, replyTargetMinutes, now))
        .sort(byOldestInbound);
    case "unread":
      return conversations.filter((c) => c.unread_count > 0);
    case "waiting":
      return conversations.filter(isAwaitingReply).sort(byOldestInbound);
    case "expiring":
      return conversations.filter((c) => isWindowClosing(c, now)).sort(byOldestInbound);
    case "unassigned":
      return conversations.filter((c) => c.status === "open" && !c.assigned_agent_id);
    default:
      return conversations.filter((c) => c.status === (filter as ConversationStatus));
  }
}

export type TeamFilter = "all" | "mine" | "none" | string;

/**
 * Team queue filter. "mine" keeps chats in any team the viewer belongs
 * to; "none" keeps chats outside every queue; a team id keeps that queue.
 */
export function applyTeamFilter(
  conversations: Conversation[],
  filter: TeamFilter,
  myTeamIds: string[],
): Conversation[] {
  if (filter === "all") return conversations;
  if (filter === "none") return conversations.filter((c) => !c.team_id);
  if (filter === "mine") {
    const mine = new Set(myTeamIds);
    return conversations.filter((c) => !!c.team_id && mine.has(c.team_id));
  }
  return conversations.filter((c) => c.team_id === filter);
}
