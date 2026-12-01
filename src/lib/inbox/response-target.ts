import type { Conversation } from "@/types";
import { isAwaitingReply } from "./inbox-filters";

export type TargetState = "ok" | "soon" | "overdue";

export interface WaitInfo {
  /** Whole minutes the customer has been waiting for a reply. */
  minutes: number;
  state: TargetState;
}

/**
 * How long the customer has waited since their first unanswered message
 * (approximated by the last inbound time), measured against the
 * account's reply target. "soon" is the last 20% before the target.
 * Null when nobody is waiting.
 */
export function waitInfo(
  c: Pick<Conversation, "status" | "last_inbound_at" | "last_reply_at">,
  targetMinutes: number,
  now: number,
): WaitInfo | null {
  if (!isAwaitingReply(c as Conversation) || !c.last_inbound_at) return null;
  const since = new Date(c.last_inbound_at).getTime();
  if (!Number.isFinite(since)) return null;
  const minutes = Math.max(0, Math.floor((now - since) / 60_000));
  const target = Math.max(1, targetMinutes || 5);
  const state: TargetState =
    minutes >= target ? "overdue" : minutes >= target * 0.8 ? "soon" : "ok";
  return { minutes, state };
}

export function isOverdue(
  c: Pick<Conversation, "status" | "last_inbound_at" | "last_reply_at">,
  targetMinutes: number,
  now: number,
): boolean {
  return waitInfo(c, targetMinutes, now)?.state === "overdue";
}

/** Compact wait label: 45m, 3h, 2d. */
export function formatWait(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}
