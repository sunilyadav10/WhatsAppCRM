import type { SupabaseClient } from '@supabase/supabase-js';

import { chunk, fetchAllInChunks, fetchAllPages } from '@/lib/supabase/paged-query';
import { normalizePhone } from '@/lib/whatsapp/phone-utils';
import { cleanRules, countSegmentContacts, fetchSegmentContactIds, type SegmentRules } from '@/lib/segments';
import type { Contact } from '@/types';

export type CustomFieldOperator = 'is' | 'is_not' | 'contains';

export interface CustomFieldFilter {
  fieldId: string;
  operator: CustomFieldOperator;
  value: string;
}

export type AudienceType = 'all' | 'tags' | 'custom_field' | 'csv' | 'segment';

export interface CsvAudienceRow {
  phone: string;
  name?: string;
}

export interface AudienceConfig {
  type: AudienceType;
  tagIds?: string[];
  customField?: CustomFieldFilter;
  csvContacts?: CsvAudienceRow[];
  excludeTagIds?: string[];
  /** 'segment' audiences: the rules (a saved segment's, or built here). */
  segment?: SegmentRules;
  /** The saved segment these rules came from, when there is one. */
  segmentId?: string;
  /** Shown in the summary and stored on the broadcast. */
  segmentName?: string;
}

/** A segment audience needs at least one complete rule. */
export function hasSegmentRules(
  audience: AudienceConfig,
): audience is AudienceConfig & { segment: SegmentRules } {
  return !!audience.segment && cleanRules(audience.segment).conditions.length > 0;
}

async function withContext<T>(label: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to fetch ${label}: ${message}`);
  }
}

export function fetchTaggedContactIds(
  db: SupabaseClient,
  tagIds: readonly string[],
): Promise<Set<string>> {
  return withContext('contact tags', async () => {
    const rows = await fetchAllInChunks<{ contact_id: string }, string>(
      tagIds,
      (slice, from, to) =>
        db
          .from('contact_tags')
          .select('contact_id')
          .in('tag_id', slice)
          .order('id')
          .range(from, to),
    );
    return new Set(rows.map((row) => row.contact_id));
  });
}

export function fetchCustomFieldContactIds(
  db: SupabaseClient,
  filter: CustomFieldFilter,
): Promise<Set<string>> {
  return withContext('custom field matches', async () => {
    const { fieldId, operator, value } = filter;
    const rows = await fetchAllPages<{ contact_id: string }>((from, to) => {
      let query = db
        .from('contact_custom_values')
        .select('contact_id')
        .eq('custom_field_id', fieldId);
      if (operator === 'is') query = query.eq('value', value);
      else if (operator === 'is_not') query = query.neq('value', value);
      else query = query.ilike('value', `%${value}%`);
      return query.order('id').range(from, to);
    });
    return new Set(rows.map((row) => row.contact_id));
  });
}

export function fetchContactsByIds(
  db: SupabaseClient,
  ids: readonly string[],
): Promise<Contact[]> {
  return withContext('contacts', () =>
    fetchAllInChunks<Contact, string>(ids, (slice, from, to) =>
      db.from('contacts').select('*').in('id', slice).order('id').range(from, to),
    ),
  );
}

export function fetchAllContacts(db: SupabaseClient): Promise<Contact[]> {
  return withContext('contacts', () =>
    fetchAllPages<Contact>((from, to) =>
      db.from('contacts').select('*').order('id').range(from, to),
    ),
  );
}

async function fetchExcludedIds(
  db: SupabaseClient,
  audience: AudienceConfig,
): Promise<Set<string>> {
  if (!audience.excludeTagIds || audience.excludeTagIds.length === 0) {
    return new Set();
  }
  return fetchTaggedContactIds(db, audience.excludeTagIds);
}

function hasCustomFieldFilter(
  audience: AudienceConfig,
): audience is AudienceConfig & { customField: CustomFieldFilter } {
  return Boolean(audience.customField?.fieldId);
}

async function fetchAudienceContactIds(
  db: SupabaseClient,
  audience: AudienceConfig,
): Promise<Set<string> | null> {
  if (audience.type === 'tags' && audience.tagIds && audience.tagIds.length > 0) {
    return fetchTaggedContactIds(db, audience.tagIds);
  }
  if (audience.type === 'custom_field' && hasCustomFieldFilter(audience)) {
    return fetchCustomFieldContactIds(db, audience.customField);
  }
  if (audience.type === 'segment' && hasSegmentRules(audience)) {
    return fetchSegmentContactIds(db, audience.segment);
  }
  return null;
}

export async function resolveAudienceContacts(
  db: SupabaseClient,
  audience: AudienceConfig,
  resolveCsv: (rows: CsvAudienceRow[]) => Promise<Contact[]>,
): Promise<Contact[]> {
  const excluded = await fetchExcludedIds(db, audience);
  const keep = (contact: Contact) => !excluded.has(contact.id);

  if (audience.type === 'all') {
    return (await fetchAllContacts(db)).filter(keep);
  }
  if (audience.type === 'csv') {
    if (!audience.csvContacts) return [];
    return (await resolveCsv(audience.csvContacts)).filter(keep);
  }

  const ids = await fetchAudienceContactIds(db, audience);
  if (!ids) return [];
  const wanted = [...ids].filter((id) => !excluded.has(id));
  if (wanted.length === 0) return [];
  return fetchContactsByIds(db, wanted);
}

export async function countAudience(
  db: SupabaseClient,
  audience: AudienceConfig,
): Promise<number | null> {
  if (audience.type === 'csv') {
    return audience.csvContacts && audience.csvContacts.length > 0
      ? audience.csvContacts.length
      : null;
  }

  if (audience.type === 'all') {
    const { count, error } = await db
      .from('contacts')
      .select('id', { count: 'exact', head: true });
    if (error) throw new Error(`Failed to count contacts: ${error.message}`);
    const total = count ?? 0;
    const excluded = await fetchExcludedIds(db, audience);
    return Math.max(0, total - excluded.size);
  }

  if (audience.type === 'custom_field' && !audience.customField?.value) {
    return null;
  }

  if (audience.type === 'segment') {
    if (!hasSegmentRules(audience)) return null;
    // Without exclusions the database can count on its own.
    if (!audience.excludeTagIds || audience.excludeTagIds.length === 0) {
      return countSegmentContacts(db, audience.segment);
    }
  }

  const ids = await fetchAudienceContactIds(db, audience);
  if (!ids) return null;
  const excluded = await fetchExcludedIds(db, audience);
  let size = 0;
  for (const id of ids) if (!excluded.has(id)) size++;
  return size;
}

/** Ids of every contact that has opted out of marketing (migration 066). */
export function fetchOptedOutContactIds(db: SupabaseClient): Promise<Set<string>> {
  return withContext('opted-out contacts', async () => {
    const rows = await fetchAllPages<{ id: string }>((from, to) =>
      db
        .from('contacts')
        .select('id')
        .not('opted_out_at', 'is', null)
        .order('id')
        .range(from, to),
    );
    return new Set(rows.map((row) => row.id));
  });
}

/**
 * How many people in this audience have opted out and will be skipped
 * when the broadcast sends. Shown next to the estimate so the number
 * that actually goes out is never a surprise.
 */
export async function countOptedOutInAudience(
  db: SupabaseClient,
  audience: AudienceConfig,
): Promise<number> {
  if (audience.type === 'csv') {
    const keys = [
      ...new Set((audience.csvContacts ?? []).map((r) => normalizePhone(r.phone)).filter(Boolean)),
    ];
    const found = new Set<string>();
    for (const slice of chunk(keys)) {
      const { data, error } = await db
        .from('contacts')
        .select('phone_normalized')
        .in('phone_normalized', slice)
        .not('opted_out_at', 'is', null);
      if (error) throw new Error(`Failed to fetch opted-out contacts: ${error.message}`);
      for (const row of (data ?? []) as { phone_normalized: string }[]) found.add(row.phone_normalized);
    }
    return found.size;
  }

  const optedOut = await fetchOptedOutContactIds(db);
  if (optedOut.size === 0) return 0;
  const excluded = await fetchExcludedIds(db, audience);

  if (audience.type === 'all') {
    let n = 0;
    for (const id of optedOut) if (!excluded.has(id)) n++;
    return n;
  }

  const ids = await fetchAudienceContactIds(db, audience);
  if (!ids) return 0;
  let n = 0;
  for (const id of ids) if (optedOut.has(id) && !excluded.has(id)) n++;
  return n;
}
