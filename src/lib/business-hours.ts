// ============================================================
// Business hours and the away message (migration 067).
// ============================================================

import { isValidTimeZone } from '@/lib/automations/time-of-day';

export const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type DayKey = (typeof DAY_KEYS)[number];

export interface TimeRange {
  from: string;
  to: string;
}

export interface BusinessHours {
  timezone: string;
  days: Record<DayKey, TimeRange[]>;
}

/** One away message per conversation within this many hours. */
export const AWAY_COOLDOWN_HOURS = 12;
export const MAX_AWAY_MESSAGE_LEN = 1000;
const MAX_RANGES_PER_DAY = 3;

const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;

function toMinutes(clock: string): number {
  const [h, m] = clock.split(':').map(Number);
  return h * 60 + m;
}

export function defaultBusinessHours(timezone = 'UTC'): BusinessHours {
  const weekday = [{ from: '09:00', to: '18:00' }];
  return {
    timezone,
    days: { mon: weekday, tue: weekday, wed: weekday, thu: weekday, fri: weekday, sat: [], sun: [] },
  };
}

/**
 * Validate stored or submitted hours. Returns null for anything
 * malformed, so a bad value means "always open" rather than a crash.
 * A range must start before it ends (no overnight ranges; split them
 * across two days instead).
 */
export function parseBusinessHours(raw: unknown): BusinessHours | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as { timezone?: unknown; days?: unknown };
  if (!isValidTimeZone(obj.timezone)) return null;
  const daysIn = (obj.days && typeof obj.days === 'object' ? obj.days : {}) as Record<string, unknown>;
  const days = {} as Record<DayKey, TimeRange[]>;
  for (const key of DAY_KEYS) {
    const list = Array.isArray(daysIn[key]) ? (daysIn[key] as unknown[]) : [];
    const ranges: TimeRange[] = [];
    for (const item of list.slice(0, MAX_RANGES_PER_DAY)) {
      const r = item as { from?: unknown; to?: unknown };
      if (typeof r?.from !== 'string' || typeof r?.to !== 'string') return null;
      if (!CLOCK.test(r.from) || !CLOCK.test(r.to)) return null;
      if (toMinutes(r.from) >= toMinutes(r.to)) return null;
      ranges.push({ from: r.from, to: r.to });
    }
    days[key] = ranges;
  }
  return { timezone: obj.timezone as string, days };
}

/** Weekday and minutes-since-midnight for `now` in `timeZone`. */
export function localDayAndMinutes(now: Date, timeZone: string): { day: DayKey; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const weekday = (parts.find((p) => p.type === 'weekday')?.value ?? 'Mon').slice(0, 3).toLowerCase();
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  const day = (DAY_KEYS as readonly string[]).includes(weekday) ? (weekday as DayKey) : 'mon';
  return { day, minutes: hour * 60 + minute };
}

/** True when `now` falls inside one of today's ranges. No hours set = open. */
export function isOpenAt(hours: BusinessHours | null, now: Date): boolean {
  if (!hours) return true;
  const { day, minutes } = localDayAndMinutes(now, hours.timezone);
  return hours.days[day].some((r) => minutes >= toMinutes(r.from) && minutes < toMinutes(r.to));
}

export interface AwaySettingsRow {
  business_hours?: unknown;
  away_message_enabled?: boolean | null;
  away_message?: string | null;
}

/** The away text to send now, or null when it shouldn't go out. */
export function awayMessageFor(row: AwaySettingsRow | null | undefined, now: Date): string | null {
  if (!row?.away_message_enabled) return null;
  const text = row.away_message?.trim();
  if (!text) return null;
  const hours = parseBusinessHours(row.business_hours);
  if (!hours) return null;
  return isOpenAt(hours, now) ? null : text;
}
