import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { planAuthEmails, verifyHookSignature, verifyUrl } from './auth-hook';

const KEY = Buffer.from('test-signing-key-0123456789abcdef');
const SECRET = `v1,whsec_${KEY.toString('base64')}`;
const NOW = 1_800_000_000;

function signed(body: string, opts: { ts?: number; key?: Buffer } = {}) {
  const ts = String(opts.ts ?? NOW);
  const sig = createHmac('sha256', opts.key ?? KEY).update(`msg_1.${ts}.${body}`).digest('base64');
  return new Headers({ 'webhook-id': 'msg_1', 'webhook-timestamp': ts, 'webhook-signature': `v1,${sig}` });
}

describe('verifyHookSignature', () => {
  const body = '{"a":1}';

  it('accepts a valid signature', () => {
    expect(verifyHookSignature(body, signed(body), SECRET, NOW)).toBe(true);
  });

  it('accepts one of several signatures (key rotation)', () => {
    const h = signed(body);
    h.set('webhook-signature', `v1,AAAA ${h.get('webhook-signature')}`);
    expect(verifyHookSignature(body, h, SECRET, NOW)).toBe(true);
  });

  it('rejects a tampered body, wrong key, stale timestamp or missing secret', () => {
    expect(verifyHookSignature('{"a":2}', signed(body), SECRET, NOW)).toBe(false);
    expect(verifyHookSignature(body, signed(body, { key: Buffer.from('other') }), SECRET, NOW)).toBe(false);
    expect(verifyHookSignature(body, signed(body, { ts: NOW - 600 }), SECRET, NOW)).toBe(false);
    expect(verifyHookSignature(body, signed(body), undefined, NOW)).toBe(false);
    expect(verifyHookSignature(body, new Headers(), SECRET, NOW)).toBe(false);
  });
});

const OPTS = { supabaseUrl: 'https://proj.supabase.co', appUrl: 'https://app.example.com' };

describe('planAuthEmails', () => {
  it('builds a branded sign-up confirmation with a verify link', () => {
    const [e] = planAuthEmails(
      {
        user: { email: 'sara@hotel.com' },
        email_data: {
          email_action_type: 'signup',
          token_hash: 'pkce_abc',
          redirect_to: 'https://app.example.com/auth/callback?next=/dashboard',
        },
      },
      OPTS,
    );
    expect(e.to).toBe('sara@hotel.com');
    expect(e.email.subject).toBe('Confirm your email for StayLine');
    const url = verifyUrl(OPTS.supabaseUrl, 'pkce_abc', 'signup', 'https://app.example.com/auth/callback?next=/dashboard');
    expect(url).toBe(
      'https://proj.supabase.co/auth/v1/verify?token=pkce_abc&type=signup&redirect_to=https%3A%2F%2Fapp.example.com%2Fauth%2Fcallback%3Fnext%3D%2Fdashboard',
    );
    expect(e.email.html).toContain(url.replace(/&/g, '&amp;'));
    expect(e.email.html).toContain('src="https://app.example.com/brand/laurel.png"');
    expect(e.email.html).not.toContain('{{');
  });

  it('maps the OTP "email" type onto the magic link template', () => {
    const [e] = planAuthEmails(
      { user: { email: 'a@b.co' }, email_data: { email_action_type: 'email', token_hash: 'h' } },
      OPTS,
    );
    expect(e.email.subject).toBe('Your StayLine sign-in link');
    expect(e.email.html).toContain('type=magiclink');
  });

  it('puts the code in a reauthentication email', () => {
    const [e] = planAuthEmails(
      { user: { email: 'a@b.co' }, email_data: { email_action_type: 'reauthentication', token: '482913' } },
      OPTS,
    );
    expect(e.email.html).toContain('482913');
    expect(e.email.text).toContain('482913');
  });

  it('sends secure email change to both addresses with the swapped hashes', () => {
    const out = planAuthEmails(
      {
        user: { email: 'old@a.co', new_email: 'new@a.co' },
        email_data: { email_action_type: 'email_change', token_hash: 'for_new', token_hash_new: 'for_current' },
      },
      OPTS,
    );
    expect(out.map((o) => o.to)).toEqual(['old@a.co', 'new@a.co']);
    expect(out[0].email.html).toContain('token=for_current');
    expect(out[1].email.html).toContain('token=for_new');
    expect(out[0].email.html).toContain('from old@a.co to new@a.co');
  });

  it('sends one email to the new address when secure change is off', () => {
    const out = planAuthEmails(
      { user: { email: 'old@a.co', new_email: 'new@a.co' }, email_data: { email_action_type: 'email_change', token_hash: 'h' } },
      OPTS,
    );
    expect(out.map((o) => o.to)).toEqual(['new@a.co']);
  });

  it('sends plain security notices', () => {
    const [e] = planAuthEmails(
      { user: { email: 'a@b.co' }, email_data: { email_action_type: 'password_changed_notification' } },
      OPTS,
    );
    expect(e.email.subject).toBe('Your StayLine password was changed');
  });

  it('escapes user-controlled values', () => {
    const [e] = planAuthEmails(
      {
        user: { email: '<b>x</b>@a.co', new_email: 'n@a.co' },
        email_data: { email_action_type: 'email_change', token_hash: 'h', token_hash_new: 'h2' },
      },
      OPTS,
    );
    expect(e.email.html).not.toContain('<b>x</b>');
  });

  it('throws on unknown types or missing tokens', () => {
    expect(() => planAuthEmails({ user: { email: 'a@b.co' }, email_data: { email_action_type: 'weird' } }, OPTS)).toThrow();
    expect(() => planAuthEmails({ user: { email: 'a@b.co' }, email_data: { email_action_type: 'recovery' } }, OPTS)).toThrow();
    expect(() => planAuthEmails({ email_data: { email_action_type: 'recovery', token_hash: 'h' } }, OPTS)).toThrow();
  });
});
