import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

import { defaultBusinessHours } from '@/lib/business-hours';
import { maybeSendAwayMessage } from './away-message';

const CLOSED = new Date('2026-11-30T20:00:00Z'); // Monday evening UTC
const OPEN = new Date('2026-11-30T10:00:00Z');

function fakeDb(account: Record<string, unknown>, conv: { away_message_sent_at: string | null }) {
  return {
    from(table: string) {
      if (table === 'accounts') {
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () => ({ data: account, error: null }),
        };
        return chain;
      }
      let patch: Record<string, unknown> = {};
      let cutoff = '';
      const chain: Record<string, unknown> = {
        update: (p: Record<string, unknown>) => {
          patch = p;
          return chain;
        },
        eq: () => chain,
        or: (expr: string) => {
          cutoff = expr.split('lt.')[1] ?? '';
          return chain;
        },
        select: async () => {
          const ok = conv.away_message_sent_at === null || conv.away_message_sent_at < cutoff;
          if (ok) conv.away_message_sent_at = patch.away_message_sent_at as string;
          return { data: ok ? [{ id: 'conv' }] : [], error: null };
        },
      };
      return chain;
    },
  } as unknown as SupabaseClient;
}

const account = {
  business_hours: defaultBusinessHours('UTC'),
  away_message_enabled: true,
  away_message: 'Closed now, back at 9.',
};

describe('maybeSendAwayMessage', () => {
  it('sends once while closed, then waits for the cooldown', async () => {
    const conv = { away_message_sent_at: null as string | null };
    const db = fakeDb(account, conv);
    const reply = vi.fn().mockResolvedValue(undefined);
    expect(await maybeSendAwayMessage({ db, accountId: 'a', conversationId: 'c', reply, now: CLOSED })).toBe(true);
    expect(reply).toHaveBeenCalledWith('Closed now, back at 9.');

    const later = new Date(CLOSED.getTime() + 60 * 60 * 1000);
    expect(await maybeSendAwayMessage({ db, accountId: 'a', conversationId: 'c', reply, now: later })).toBe(false);

    const nextNight = new Date(CLOSED.getTime() + 24 * 60 * 60 * 1000);
    expect(await maybeSendAwayMessage({ db, accountId: 'a', conversationId: 'c', reply, now: nextNight })).toBe(true);
    expect(reply).toHaveBeenCalledTimes(2);
  });

  it('stays quiet during business hours', async () => {
    const reply = vi.fn();
    const db = fakeDb(account, { away_message_sent_at: null });
    expect(await maybeSendAwayMessage({ db, accountId: 'a', conversationId: 'c', reply, now: OPEN })).toBe(false);
    expect(reply).not.toHaveBeenCalled();
  });

  it('never throws when sending fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const db = fakeDb(account, { away_message_sent_at: null });
    const reply = vi.fn().mockRejectedValue(new Error('meta down'));
    expect(await maybeSendAwayMessage({ db, accountId: 'a', conversationId: 'c', reply, now: CLOSED })).toBe(false);
  });
});
