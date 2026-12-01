import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Saved segments (migration 074). A segment is a set of rules over
 * contacts, evaluated in the database by contact_matches_segment(), so
 * the Contacts list, a broadcast audience and its count always agree.
 *
 * Keep the fields and operators here in step with
 * public.contact_matches_rule(). A rule the database does not know
 * matches nothing, so an unknown rule can never widen an audience.
 */

export type SegmentMatch = 'all' | 'any';

export type SegmentField =
  | 'tag'
  | 'custom_field'
  | 'name'
  | 'email'
  | 'company'
  | 'country'
  | 'consent'
  | 'created'
  | 'last_inbound'
  | 'broadcast'
  | 'ad';

export type SegmentOperator =
  | 'has'
  | 'has_not'
  | 'is'
  | 'is_not'
  | 'contains'
  | 'is_empty'
  | 'is_not_empty'
  | 'opted_in'
  | 'opted_out'
  | 'within_days'
  | 'older_than_days'
  | 'not_within_days'
  | 'received'
  | 'not_read'
  | 'read'
  | 'read_no_reply'
  | 'replied'
  | 'not_replied'
  | 'tapped'
  | 'failed'
  | 'not_sent'
  | 'from_ad'
  | 'not_from_ad'
  | 'ad_is';

export interface SegmentCondition {
  field: SegmentField;
  op: SegmentOperator;
  value?: string;
  /** custom_field rules: which field. */
  field_id?: string;
  /** broadcast rules: which earlier broadcast. */
  broadcast_id?: string;
}

export interface SegmentRules {
  match: SegmentMatch;
  conditions: SegmentCondition[];
}

export interface Segment {
  id: string;
  account_id: string;
  name: string;
  rules: SegmentRules;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/** What kind of value an operator needs from the person. */
export type ValueKind = 'none' | 'tag' | 'text' | 'country' | 'days' | 'custom_field' | 'broadcast';

const TEXT_OPS: SegmentOperator[] = ['is', 'is_not', 'contains', 'is_empty', 'is_not_empty'];

export const BROADCAST_RESULTS: SegmentOperator[] = [
  'received',
  'not_read',
  'read',
  'read_no_reply',
  'replied',
  'not_replied',
  'tapped',
  'failed',
  'not_sent',
];

export const SEGMENT_FIELDS: Record<SegmentField, { ops: SegmentOperator[] }> = {
  tag: { ops: ['has', 'has_not'] },
  custom_field: { ops: TEXT_OPS },
  name: { ops: TEXT_OPS },
  email: { ops: TEXT_OPS },
  company: { ops: TEXT_OPS },
  country: { ops: ['is', 'is_not'] },
  consent: { ops: ['opted_in', 'opted_out'] },
  created: { ops: ['within_days', 'older_than_days'] },
  last_inbound: { ops: ['within_days', 'not_within_days'] },
  broadcast: { ops: BROADCAST_RESULTS },
  ad: { ops: ['from_ad', 'not_from_ad', 'ad_is'] },
};

export const SEGMENT_FIELD_ORDER: SegmentField[] = [
  'tag',
  'country',
  'last_inbound',
  'broadcast',
  'ad',
  'consent',
  'created',
  'custom_field',
  'name',
  'email',
  'company',
];

export const EMPTY_RULES: SegmentRules = { match: 'all', conditions: [] };

/** The value input a condition shows, after its field/operator pickers. */
export function valueKind(cond: Pick<SegmentCondition, 'field' | 'op'>): ValueKind {
  if (cond.op === 'is_empty' || cond.op === 'is_not_empty') return 'none';
  switch (cond.field) {
    case 'tag':
      return 'tag';
    case 'country':
      return 'country';
    case 'consent':
      return 'none';
    case 'created':
    case 'last_inbound':
      return 'days';
    case 'broadcast':
      return 'none';
    case 'ad':
      return cond.op === 'ad_is' ? 'text' : 'none';
    default:
      return 'text';
  }
}

/** A fresh condition for a field, with its first operator picked. */
export function newCondition(field: SegmentField): SegmentCondition {
  const op = SEGMENT_FIELDS[field].ops[0];
  const base: SegmentCondition = { field, op };
  if (field === 'created' || field === 'last_inbound') base.value = '30';
  if (field === 'broadcast') base.op = 'read_no_reply';
  return base;
}

/** Switching field keeps nothing that would not make sense any more. */
export function changeField(cond: SegmentCondition, field: SegmentField): SegmentCondition {
  if (cond.field === field) return cond;
  return newCondition(field);
}

export function changeOperator(cond: SegmentCondition, op: SegmentOperator): SegmentCondition {
  if (!SEGMENT_FIELDS[cond.field].ops.includes(op)) return cond;
  const next: SegmentCondition = { ...cond, op };
  if (valueKind(next) === 'none') delete next.value;
  return next;
}

/** True when the condition has everything it needs to be evaluated. */
export function isConditionComplete(cond: SegmentCondition): boolean {
  const field = SEGMENT_FIELDS[cond.field];
  if (!field || !field.ops.includes(cond.op)) return false;
  if (cond.field === 'custom_field' && !cond.field_id) return false;
  if (cond.field === 'broadcast' && !cond.broadcast_id) return false;
  const kind = valueKind(cond);
  if (kind === 'none') return true;
  const value = (cond.value ?? '').trim();
  if (kind === 'days') return /^\d{1,4}$/.test(value) && Number(value) > 0;
  if (kind === 'text' && (cond.op === 'contains' || cond.op === 'ad_is')) return value.length > 0;
  if (kind === 'text') return true; // "is" blank is a fair question
  return value.length > 0;
}

/**
 * The rules to save or query: incomplete conditions dropped, values
 * trimmed, unknown keys removed.
 */
export function cleanRules(rules: SegmentRules): SegmentRules {
  const conditions = rules.conditions.filter(isConditionComplete).map((c) => {
    const out: SegmentCondition = { field: c.field, op: c.op };
    if (valueKind(c) !== 'none' && c.value !== undefined) out.value = c.value.trim();
    if (c.field === 'custom_field') out.field_id = c.field_id;
    if (c.field === 'broadcast') out.broadcast_id = c.broadcast_id;
    return out;
  });
  return { match: rules.match === 'any' ? 'any' : 'all', conditions };
}

/** Read rules stored as JSON, tolerating older or hand-edited shapes. */
export function parseRules(raw: unknown): SegmentRules {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_RULES, conditions: [] };
  const obj = raw as { match?: unknown; conditions?: unknown };
  const conditions = Array.isArray(obj.conditions)
    ? (obj.conditions.filter(
        (c) =>
          c &&
          typeof c === 'object' &&
          typeof (c as SegmentCondition).field === 'string' &&
          (c as SegmentCondition).field in SEGMENT_FIELDS &&
          typeof (c as SegmentCondition).op === 'string',
      ) as SegmentCondition[])
    : [];
  return { match: obj.match === 'any' ? 'any' : 'all', conditions };
}

/** A retargeting audience: everyone with this result on that broadcast. */
export function retargetRules(broadcastId: string, result: SegmentOperator): SegmentRules {
  return {
    match: 'all',
    conditions: [{ field: 'broadcast', op: result, broadcast_id: broadcastId }],
  };
}

export const RETARGET_RESULTS: SegmentOperator[] = [
  'not_read',
  'read_no_reply',
  'replied',
  'tapped',
  'failed',
];

export function isRetargetResult(value: string | null | undefined): value is SegmentOperator {
  return !!value && (RETARGET_RESULTS as string[]).includes(value);
}

const PAGE = 1000;

/** Every contact id in a segment, paged so large audiences are complete. */
export async function fetchSegmentContactIds(
  db: SupabaseClient,
  rules: SegmentRules,
): Promise<Set<string>> {
  const cleaned = cleanRules(rules);
  const ids = new Set<string>();
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await db.rpc('segment_contact_ids', {
      p_rules: cleaned,
      p_limit: PAGE,
      p_offset: offset,
    });
    if (error) throw new Error(`Failed to fetch segment contacts: ${error.message}`);
    const rows = (data ?? []) as { id: string }[];
    for (const row of rows) ids.add(row.id);
    if (rows.length < PAGE) break;
  }
  return ids;
}

export async function countSegmentContacts(
  db: SupabaseClient,
  rules: SegmentRules,
): Promise<number> {
  const { data, error } = await db.rpc('count_segment_contacts', { p_rules: cleanRules(rules) });
  if (error) throw new Error(`Failed to count segment: ${error.message}`);
  return Number(data ?? 0);
}
