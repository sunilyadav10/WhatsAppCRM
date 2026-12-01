import type { Conversation } from "@/types";

/** True while the chat is hidden from the inbox by a snooze. */
export function isSnoozed(c: Pick<Conversation, "snoozed_until">, now: number): boolean {
  if (!c.snoozed_until) return false;
  const until = new Date(c.snoozed_until).getTime();
  return Number.isFinite(until) && until > now;
}

export type SnoozePreset = "1h" | "3h" | "tomorrow" | "nextWeek";

export const SNOOZE_PRESETS: SnoozePreset[] = ["1h", "3h", "tomorrow", "nextWeek"];

/**
 * When a preset snooze ends, in the viewer's local time. "Tomorrow" and
 * "Next week" land at 9:00 so the chat comes back at the start of a
 * working day; next week means the coming Monday.
 */
export function snoozeUntil(preset: SnoozePreset, from: Date = new Date()): Date {
  const d = new Date(from.getTime());
  switch (preset) {
    case "1h":
      return new Date(d.getTime() + 60 * 60 * 1000);
    case "3h":
      return new Date(d.getTime() + 3 * 60 * 60 * 1000);
    case "tomorrow":
      d.setDate(d.getDate() + 1);
      d.setHours(9, 0, 0, 0);
      return d;
    case "nextWeek": {
      const day = d.getDay(); // 0 Sunday .. 6 Saturday
      const add = ((8 - day) % 7) || 7;
      d.setDate(d.getDate() + add);
      d.setHours(9, 0, 0, 0);
      return d;
    }
  }
}

/** Parse a `datetime-local` value; only future times are accepted. */
export function parseCustomSnooze(value: string, now: number): Date | null {
  if (!value) return null;
  const d = new Date(value);
  if (!Number.isFinite(d.getTime()) || d.getTime() <= now + 60_000) return null;
  return d;
}
