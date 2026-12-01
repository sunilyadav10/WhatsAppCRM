import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/paged-query', () => ({
  fetchAllPages: vi.fn(async () => [{ id: 'conv1' }]),
  fetchAllInChunks: vi.fn(async () => [
    { media_url: 'https://x.supabase.co/storage/v1/object/chat-media/account-acc1/a.jpg' },
    { media_url: 'https://x.supabase.co/storage/v1/object/chat-media/account-other/b.jpg' },
  ]),
}));
vi.mock('@/lib/storage/chat-media-url', () => ({
  CHAT_MEDIA_BUCKET_ID: 'chat-media',
  chatMediaPath: (url: string | null) => (url ? url.split('/chat-media/')[1] ?? null : null),
}));

import { eraseContactData, maskPhone } from './personal-data';

describe('maskPhone', () => {
  it('keeps the country code and last four digits', () => {
    expect(maskPhone('+91 91510 50709')).toBe('+91…0709');
    expect(maskPhone('123')).toBe('…');
    expect(maskPhone(null)).toBe('…');
  });
});

type Op = { table: string; op: string; args: unknown[] };

function fakeDb() {
  const ops: Op[] = [];
  const removed: string[][] = [];
  const db = {
    storage: {
      from: () => ({
        remove: async (paths: string[]) => {
          removed.push(paths);
          return { error: null };
        },
      }),
    },
    from(table: string) {
      const chain: Record<string, unknown> = {};
      const record = (op: string) => (...args: unknown[]) => {
        ops.push({ table, op, args });
        return chain;
      };
      for (const op of ['select', 'update', 'delete', 'insert', 'eq', 'in', 'is', 'not', 'order', 'range']) {
        chain[op] = record(op);
      }
      chain.maybeSingle = async () => ({
        data: { id: 'c1', account_id: 'acc1', name: 'Asha', phone: '+919151050709' },
        error: null,
      });
      chain.then = (resolve: (v: unknown) => void) => resolve({ data: null, error: null, count: 3 });
      return chain;
    },
  };
  return { db, ops, removed };
}

describe('eraseContactData', () => {
  it("removes only this account's files, deletes the contact and leaves a masked log entry", async () => {
    const { db, ops, removed } = fakeDb();
    const result = await eraseContactData(db as never, 'acc1', 'c1', 'admin1');

    expect(removed).toEqual([['account-acc1/a.jpg']]);
    expect(result).toEqual({ messages: 3, files: 1, conversations: 1 });

    const contactDelete = ops.findIndex((o) => o.table === 'contacts' && o.op === 'delete');
    expect(contactDelete).toBeGreaterThan(-1);
    expect(ops[contactDelete + 1]).toMatchObject({ op: 'eq', args: ['id', 'c1'] });
    expect(ops[contactDelete + 2]).toMatchObject({ op: 'eq', args: ['account_id', 'acc1'] });

    const masked = ops.find((o) => o.table === 'activity_log' && o.op === 'update');
    expect(masked?.args[0]).toEqual({ entity_label: '+91…0709', details: {} });
    const logged = ops.find((o) => o.table === 'activity_log' && o.op === 'insert');
    expect(logged?.args[0]).toMatchObject({ action: 'contact.erased', entity_label: '+91…0709', actor_id: 'admin1' });
  });
});
