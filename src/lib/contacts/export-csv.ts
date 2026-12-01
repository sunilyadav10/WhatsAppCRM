/**
 * Contact export to CSV. The first six columns match what the import
 * modal reads (name, phone, email, company, tags, country), so an
 * exported file can be imported again as is.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

export const EXPORT_PAGE_SIZE = 1000;
/** Hard ceiling so one request can't run unbounded. */
export const MAX_EXPORT_ROWS = 100_000;

export interface ExportCustomField {
  id: string;
  field_name: string;
}

export interface ExportContactRow {
  name: string | null;
  phone: string | null;
  email: string | null;
  company: string | null;
  country: string | null;
  opted_out_at: string | null;
  created_at: string | null;
  tags: string[];
  /** custom_field_id -> value */
  custom: Record<string, string | null>;
}

const BASE_HEADERS = ['name', 'phone', 'email', 'company', 'tags', 'country', 'opted_out', 'opted_out_at', 'created_at'];

const FORMULA_START = /^[=+\-@\t\r]/;
/** Plain numbers and phone numbers such as "+44 20 7946 0958" or "-12.5". */
const PLAIN_NUMBER = /^[+-]?[\d\s().-]+$/;

/**
 * Quote one cell. Text that a spreadsheet would run as a formula gets a
 * leading apostrophe, so opening the file in Excel or Sheets can't
 * execute anything a customer typed into their name.
 */
export function csvCell(value: string | null | undefined): string {
  let text = value ?? '';
  if (FORMULA_START.test(text) && !PLAIN_NUMBER.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text) || text !== text.trim()) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function contactsCsvHeader(fields: ExportCustomField[]): string {
  return [...BASE_HEADERS, ...fields.map((f) => f.field_name)].map(csvCell).join(',');
}

export function contactCsvLine(row: ExportContactRow, fields: ExportCustomField[]): string {
  return [
    row.name,
    row.phone,
    row.email,
    row.company,
    row.tags.join('; '),
    row.country,
    row.opted_out_at ? 'yes' : 'no',
    row.opted_out_at,
    row.created_at,
    ...fields.map((f) => row.custom[f.id] ?? ''),
  ]
    .map(csvCell)
    .join(',');
}

interface RawContact {
  name: string | null;
  phone: string | null;
  email: string | null;
  company: string | null;
  country?: string | null;
  opted_out_at: string | null;
  created_at: string | null;
  contact_tags?: { tags: { name: string } | { name: string }[] | null }[] | null;
  contact_custom_values?: { custom_field_id: string; value: string | null }[] | null;
}

export function toExportRow(raw: RawContact): ExportContactRow {
  const tags: string[] = [];
  for (const ct of raw.contact_tags ?? []) {
    const t = ct.tags;
    for (const tag of Array.isArray(t) ? t : t ? [t] : []) {
      if (tag?.name && !tags.includes(tag.name)) tags.push(tag.name);
    }
  }
  const custom: Record<string, string | null> = {};
  for (const v of raw.contact_custom_values ?? []) custom[v.custom_field_id] = v.value;
  return {
    name: raw.name,
    phone: raw.phone,
    email: raw.email,
    company: raw.company,
    country: raw.country ?? null,
    opted_out_at: raw.opted_out_at,
    created_at: raw.created_at,
    tags,
    custom,
  };
}

/**
 * Build the whole CSV for one account, reading contacts a page at a
 * time. Starts with a byte order mark so Excel opens UTF-8 names
 * correctly.
 */
export async function buildContactsCsv(
  db: SupabaseClient,
  accountId: string,
): Promise<{ csv: string; rows: number; truncated: boolean }> {
  const { data: fieldData, error: fieldError } = await db
    .from('custom_fields')
    .select('id, field_name')
    .eq('account_id', accountId)
    .order('created_at', { ascending: true });
  if (fieldError) throw fieldError;
  const fields = (fieldData ?? []) as ExportCustomField[];

  const lines = [contactsCsvHeader(fields)];
  let rows = 0;
  let truncated = false;
  for (let from = 0; ; from += EXPORT_PAGE_SIZE) {
    const { data, error } = await db
      .from('contacts')
      .select(
        'name, phone, email, company, country, opted_out_at, created_at, contact_tags(tags(name)), contact_custom_values(custom_field_id, value)',
      )
      .eq('account_id', accountId)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + EXPORT_PAGE_SIZE - 1);
    if (error) throw error;
    const page = (data ?? []) as RawContact[];
    for (const raw of page) lines.push(contactCsvLine(toExportRow(raw), fields));
    rows += page.length;
    if (page.length < EXPORT_PAGE_SIZE) break;
    if (rows >= MAX_EXPORT_ROWS) {
      truncated = true;
      break;
    }
  }
  return { csv: `﻿${lines.join('\r\n')}\r\n`, rows, truncated };
}
