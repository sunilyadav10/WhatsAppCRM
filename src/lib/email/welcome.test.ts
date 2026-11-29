import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

import { publicBaseUrl, sendWelcomeEmailOnce } from './welcome';
import type { EmailProvider } from './providers/types';

function provider(result: Awaited<ReturnType<EmailProvider['send']>>) {
  const send = vi.fn(async () => result);
  return { send, p: { kind: 'resend', sender: { fromEmail: 'a@b.co', fromName: null, replyTo: null }, send } as EmailProvider };
}

type Row = { full_name: string | null } | null;

function fakeDb(claimRow: Row) {
  const updates: Array<Record<string, unknown>> = [];
  const db = {
    from: () => {
      let payload: Record<string, unknown> = {};
      const chain = {
        update(p: Record<string, unknown>) {
          payload = p;
          updates.push(p);
          return chain;
        },
        eq() {
          return chain;
        },
        is() {
          return chain;
        },
        select: async () => ({
          data: claimRow ? [{ user_id: 'u1', ...claimRow }] : [],
          error: null,
        }),
        then(resolve: (v: unknown) => void) {
          resolve({ data: null, error: null, payload });
        },
      };
      return chain;
    },
  };
  return { db: db as unknown as SupabaseClient, updates };
}

describe('sendWelcomeEmailOnce', () => {

  it('sends when this request wins the claim', async () => {
    const { db } = fakeDb({ full_name: 'Sara Lopez' });
    const { send, p } = provider({ status: 'sent', id: 'e1' });
    const res = await sendWelcomeEmailOnce(
      db,
      { userId: 'u1', email: 'sara@hotel.com' },
      'https://app.example.com/',
      p,
    );
    expect(res).toEqual({ status: 'sent', id: 'e1' });
    const [email] = send.mock.calls[0] as unknown as [{ to: string; html: string }];
    expect(email.to).toBe('sara@hotel.com');
    expect(email.html).toContain('Welcome, Sara');
    expect(email.html).toContain('https://app.example.com/dashboard');
  });

  it('does nothing when already welcomed', async () => {
    const { db } = fakeDb(null);
    const { send, p } = provider({ status: 'sent', id: 'x' });
    const res = await sendWelcomeEmailOnce(db, { userId: 'u1', email: 'a@b.co' }, 'https://a.co', p);
    expect(res).toEqual({ status: 'already_sent' });
    expect(send).not.toHaveBeenCalled();
  });

  it('does not burn the claim when email is not configured', async () => {
    const { db, updates } = fakeDb({ full_name: null });
    const res = await sendWelcomeEmailOnce(db, { userId: 'u1', email: 'a@b.co' }, 'https://a.co', null);
    expect(res).toEqual({ status: 'skipped', reason: 'not_configured' });
    expect(updates).toHaveLength(0);
  });

  it('releases the claim when sending fails so the next sign-in retries', async () => {
    const { db, updates } = fakeDb({ full_name: null });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { p } = provider({ status: 'failed', error: 'x' });
    await sendWelcomeEmailOnce(db, { userId: 'u1', email: 'a@b.co' }, 'https://a.co', p);
    spy.mockRestore();
    expect(updates.at(-1)).toEqual({ welcome_email_sent_at: null });
  });
});

describe('publicBaseUrl', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('prefers NEXT_PUBLIC_SITE_URL', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://crm.example.com/');
    expect(publicBaseUrl(new Request('http://localhost:3000/auth/callback'))).toBe(
      'https://crm.example.com',
    );
  });

  it('uses the forwarded host behind a proxy', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    const req = new Request('http://localhost:3000/auth/callback', {
      headers: { 'x-forwarded-host': 'abc.ngrok-free.dev', 'x-forwarded-proto': 'https' },
    });
    expect(publicBaseUrl(req)).toBe('https://abc.ngrok-free.dev');
  });
});
