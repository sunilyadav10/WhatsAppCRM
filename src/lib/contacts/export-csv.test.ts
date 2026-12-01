import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

import {
  EXPORT_PAGE_SIZE,
  buildContactsCsv,
  contactCsvLine,
  contactsCsvHeader,
  csvCell,
  toExportRow,
} from './export-csv';

describe('csvCell', () => {
  it('leaves plain text alone and quotes commas, quotes and new lines', () => {
    expect(csvCell('Ana')).toBe('Ana');
    expect(csvCell(null)).toBe('');
    expect(csvCell('Smith, Jo')).toBe('"Smith, Jo"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('a\nb')).toBe('"a\nb"');
  });

  it('defuses text a spreadsheet would run as a formula', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell('+cmd|calc')).toBe("'+cmd|calc");
    expect(csvCell('-1+2+cmd')).toBe("'-1+2+cmd");
  });

  it('keeps phone numbers and plain numbers usable', () => {
    expect(csvCell('+44 20 7946 0958')).toBe('+44 20 7946 0958');
    expect(csvCell('+919151050709')).toBe('+919151050709');
    expect(csvCell('-12.5')).toBe('-12.5');
  });
});

describe('rows', () => {
  const fields = [
    { id: 'f1', field_name: 'Room type' },
    { id: 'f2', field_name: 'VIP' },
  ];

  it('starts with the columns the importer reads, then custom fields', () => {
    expect(contactsCsvHeader(fields)).toBe(
      'name,phone,email,company,tags,country,opted_out,opted_out_at,created_at,Room type,VIP',
    );
  });

  it('flattens tags and custom values', () => {
    const row = toExportRow({
      name: 'Ana',
      phone: '+351912345678',
      email: null,
      company: 'Hotel',
      country: 'PT',
      opted_out_at: '2026-11-01T10:00:00Z',
      created_at: '2026-10-01T10:00:00Z',
      contact_tags: [{ tags: { name: 'vip' } }, { tags: [{ name: 'repeat' }] }, { tags: null }],
      contact_custom_values: [{ custom_field_id: 'f1', value: 'Suite' }],
    });
    expect(row.tags).toEqual(['vip', 'repeat']);
    expect(contactCsvLine(row, fields)).toBe(
      'Ana,+351912345678,,Hotel,vip; repeat,PT,yes,2026-11-01T10:00:00Z,2026-10-01T10:00:00Z,Suite,',
    );
  });
});

function fakeDb(total: number) {
  const calls: { table: string; range?: [number, number]; account?: string }[] = [];
  const db = {
    from(table: string) {
      const call: (typeof calls)[number] = { table };
      calls.push(call);
      const q = {
        select: () => q,
        eq: (_col: string, v: string) => {
          call.account = v;
          return q;
        },
        order: () => q,
        range: async (a: number, b: number) => {
          call.range = [a, b];
          const n = Math.max(0, Math.min(total, b + 1) - a);
          return {
            data: Array.from({ length: n }, (_, i) => ({
              name: `C${a + i}`,
              phone: `+1555${a + i}`,
              email: null,
              company: null,
              opted_out_at: null,
              created_at: null,
            })),
            error: null,
          };
        },
        then: (resolve: (v: unknown) => void) =>
          resolve({ data: [{ id: 'f1', field_name: 'Note' }], error: null }),
      };
      return q;
    },
  };
  return { db: db as unknown as SupabaseClient, calls };
}

describe('buildContactsCsv', () => {
  it('reads every page for the account and adds a BOM', async () => {
    const { db, calls } = fakeDb(EXPORT_PAGE_SIZE + 5);
    const out = await buildContactsCsv(db, 'acc-1');
    expect(out.rows).toBe(EXPORT_PAGE_SIZE + 5);
    expect(out.truncated).toBe(false);
    expect(out.csv.startsWith('﻿name,phone')).toBe(true);
    expect(out.csv.split('\r\n').filter(Boolean)).toHaveLength(EXPORT_PAGE_SIZE + 6);
    const contactCalls = calls.filter((c) => c.table === 'contacts');
    expect(contactCalls).toHaveLength(2);
    expect(calls.every((c) => c.account === 'acc-1')).toBe(true);
  });
});
