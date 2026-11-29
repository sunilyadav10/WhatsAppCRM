import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

import { handleInboundConsent, setContactConsent } from './apply';

type Row = Record<string, unknown>;

/** Tiny in-memory stand-in for the two queries apply.ts makes. */
function fakeDb(contact: Row, account: Row | null = null) {
  const db = {
    from(table: string) {
      const filters: ((r: Row) => boolean)[] = [];
      let patch: Row | null = null;
      const b = {
        select: () => b,
        update(p: Row) {
          patch = p;
          return b;
        },
        eq(col: string, v: unknown) {
          filters.push((r) => r[col] === v);
          return b;
        },
        is(col: string, v: unknown) {
          filters.push((r) => (r[col] ?? null) === v);
          return b;
        },
        not(col: string, _op: string, v: unknown) {
          filters.push((r) => (r[col] ?? null) !== v);
          return b;
        },
        maybeSingle: async () => ({ data: table === 'accounts' ? account : null, error: null }),
        then<R>(resolve: (x: unknown) => R) {
          const hit = filters.every((f) => f(contact));
          if (hit && patch) Object.assign(contact, patch);
          return Promise.resolve(resolve({ data: hit ? [{ id: contact.id }] : [], error: null }));
        },
      };
      return b;
    },
  } as unknown as SupabaseClient;
  return db;
}

const base = () => ({ id: 'c1', account_id: 'a1', opted_out_at: null as string | null });

describe('setContactConsent', () => {
  it('opts out once and keeps the first opt-out time', async () => {
    const c = base();
    const db = fakeDb(c);
    const t1 = new Date('2026-11-01T10:00:00Z');
    expect(await setContactConsent(db, 'a1', 'c1', 'opt_out', 'keyword', t1)).toBe(true);
    expect(c.opted_out_at).toBe(t1.toISOString());
    expect(await setContactConsent(db, 'a1', 'c1', 'opt_out', 'keyword', new Date())).toBe(false);
    expect(c.opted_out_at).toBe(t1.toISOString());
  });

  it('opts back in only when opted out', async () => {
    const c = base();
    const db = fakeDb(c);
    expect(await setContactConsent(db, 'a1', 'c1', 'opt_in', 'agent')).toBe(false);
    await setContactConsent(db, 'a1', 'c1', 'opt_out', 'agent');
    expect(await setContactConsent(db, 'a1', 'c1', 'opt_in', 'agent')).toBe(true);
    expect(c.opted_out_at).toBeNull();
  });

  it("won't touch another account's contact", async () => {
    const c = base();
    expect(await setContactConsent(fakeDb(c), 'other', 'c1', 'opt_out', 'api')).toBe(false);
    expect(c.opted_out_at).toBeNull();
  });
});

describe('handleInboundConsent', () => {
  it('opts out on STOP and sends the default confirmation once', async () => {
    const c = base();
    const db = fakeDb(c);
    const reply = vi.fn().mockResolvedValue(undefined);
    expect(await handleInboundConsent({ db, accountId: 'a1', contactId: 'c1', text: 'STOP', reply })).toBe('opt_out');
    expect(c.opted_out_at).not.toBeNull();
    expect(reply).toHaveBeenCalledTimes(1);
    expect(reply.mock.calls[0][0]).toMatch(/START/);

    // A second STOP is still consumed but not confirmed again.
    expect(await handleInboundConsent({ db, accountId: 'a1', contactId: 'c1', text: 'stop', reply })).toBe('opt_out');
    expect(reply).toHaveBeenCalledTimes(1);
  });

  it('uses the account reply text when set', async () => {
    const c = base();
    const db = fakeDb(c, { opt_out_reply: 'Done, no more offers.' });
    const reply = vi.fn().mockResolvedValue(undefined);
    await handleInboundConsent({ db, accountId: 'a1', contactId: 'c1', text: 'unsubscribe', reply });
    expect(reply).toHaveBeenCalledWith('Done, no more offers.');
  });

  it('ignores normal messages and disabled accounts', async () => {
    const reply = vi.fn();
    const c = base();
    expect(await handleInboundConsent({ db: fakeDb(c), accountId: 'a1', contactId: 'c1', text: 'Hi, is breakfast included?', reply })).toBeNull();
    expect(await handleInboundConsent({ db: fakeDb(c, { consent_keywords_enabled: false }), accountId: 'a1', contactId: 'c1', text: 'STOP', reply })).toBeNull();
    expect(reply).not.toHaveBeenCalled();
    expect(c.opted_out_at).toBeNull();
  });

  it('keeps the opt-out when the confirmation fails to send', async () => {
    const c = base();
    const reply = vi.fn().mockRejectedValue(new Error('meta down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await handleInboundConsent({ db: fakeDb(c), accountId: 'a1', contactId: 'c1', text: 'STOP', reply })).toBe('opt_out');
    expect(c.opted_out_at).not.toBeNull();
  });
});
