import type { BroadcastRecipient } from '@/types';
import type { SegmentOperator } from '@/lib/segments';

/**
 * Report numbers for one broadcast, worked out from its recipients.
 * The follow-up counts use the same status rules as the database
 * (contact_matches_rule, field 'broadcast'), so "12 read but did not
 * reply" here is the audience the follow-up broadcast will get.
 */

type Recipient = Pick<BroadcastRecipient, 'status' | 'button_text' | 'error_message'>;

export interface CountRow {
  label: string;
  count: number;
}

export function followUpCounts(recipients: readonly Recipient[]): Record<
  'not_read' | 'read_no_reply' | 'replied' | 'tapped' | 'failed',
  number
> {
  const out = { not_read: 0, read_no_reply: 0, replied: 0, tapped: 0, failed: 0 };
  for (const r of recipients) {
    if (r.status === 'sent' || r.status === 'delivered') out.not_read++;
    else if (r.status === 'read') out.read_no_reply++;
    else if (r.status === 'replied') out.replied++;
    else if (r.status === 'failed') out.failed++;
    if (r.button_text) out.tapped++;
  }
  return out;
}

export const FOLLOW_UP_ORDER: readonly SegmentOperator[] = [
  'read_no_reply',
  'not_read',
  'tapped',
  'replied',
  'failed',
];

/** Button taps, most tapped first. Labels compared without case. */
export function buttonTaps(recipients: readonly Recipient[]): CountRow[] {
  const counts = new Map<string, CountRow>();
  for (const r of recipients) {
    const label = r.button_text?.trim();
    if (!label) continue;
    const key = label.toLowerCase();
    const row = counts.get(key) ?? { label, count: 0 };
    row.count++;
    counts.set(key, row);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/**
 * Failure reasons, grouped. Meta errors often end with ids or numbers
 * that differ per message ("... (#131026) for 9198..."), so digits are
 * folded before grouping and the first wording seen is shown.
 */
export function failureReasons(recipients: readonly Recipient[], unknown: string): CountRow[] {
  const counts = new Map<string, CountRow>();
  for (const r of recipients) {
    if (r.status !== 'failed') continue;
    const label = r.error_message?.trim() || unknown;
    const key = label.toLowerCase().replace(/\d+/g, '#');
    const row = counts.get(key) ?? { label, count: 0 };
    row.count++;
    counts.set(key, row);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export type TemplateCategory = 'marketing' | 'utility' | 'authentication';

export function normalizeCategory(raw: string | null | undefined): TemplateCategory {
  const value = (raw ?? '').toLowerCase();
  if (value === 'utility' || value === 'authentication') return value;
  return 'marketing';
}

/**
 * Meta charges per delivered template message. Returns null when no
 * price is set, so the page can ask for one instead of showing 0.
 */
export function estimateCost(delivered: number, rate: number | null | undefined): number | null {
  if (rate === null || rate === undefined || !Number.isFinite(rate) || rate < 0) return null;
  return Math.round(Math.max(0, delivered) * rate * 100) / 100;
}

/** Parse a price typed by a person: "0.0107", "0,78", "" (clears). */
export function parseRate(input: string): number | null | 'invalid' {
  const text = input.trim().replace(',', '.');
  if (text === '') return null;
  if (!/^\d{0,6}(\.\d{0,4})?$/.test(text) || text === '.') return 'invalid';
  return Number(text);
}

export function formatMoney(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: value > 0 && value < 1 ? 4 : 2,
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}
