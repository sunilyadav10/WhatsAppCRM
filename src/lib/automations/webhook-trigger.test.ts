import { describe, expect, it } from 'vitest';

import { isWebhookToken, newWebhookToken, webhookContact, webhookUrl, webhookVars } from './webhook-trigger';

describe('webhook tokens', () => {
  it('makes 32 hex characters that pass the check, different each time', () => {
    const a = newWebhookToken();
    const b = newWebhookToken();
    expect(a).toMatch(/^[a-f0-9]{32}$/);
    expect(isWebhookToken(a)).toBe(true);
    expect(a).not.toBe(b);
  });

  it('rejects anything else', () => {
    expect(isWebhookToken('short')).toBe(false);
    expect(isWebhookToken('Z'.repeat(32))).toBe(false);
    expect(isWebhookToken("' or 1=1 --aaaaaaaaaaaaaaaaaaaaaa")).toBe(false);
    expect(isWebhookToken(undefined)).toBe(false);
  });

  it('builds the URL without double slashes', () => {
    expect(webhookUrl('https://app.example.com/', 'abc')).toBe('https://app.example.com/api/automations/hooks/abc');
  });
});

describe('webhookVars', () => {
  it('flattens one level and cleans keys', () => {
    expect(
      webhookVars({
        'Order ID': 1042,
        paid: true,
        guest: { 'First Name': 'Alex', room: { deep: 'ignored' } },
        tags: ['a'],
        empty: null,
      }),
    ).toEqual({ order_id: '1042', paid: 'true', guest_first_name: 'Alex' });
  });

  it('keeps at most 50 variables and caps long values', () => {
    const body: Record<string, unknown> = {};
    for (let i = 0; i < 80; i++) body[`k${i}`] = 'v';
    body.k0 = 'x'.repeat(5000);
    const vars = webhookVars(body);
    expect(Object.keys(vars)).toHaveLength(50);
    expect(vars.k0).toHaveLength(1000);
  });
});

describe('webhookContact', () => {
  it('reads phone, name and email at the top level', () => {
    expect(webhookContact({ phone: ' +447700900123 ', name: 'Alex', email: 'a@x.com' })).toEqual({
      phone: '+447700900123',
      name: 'Alex',
      email: 'a@x.com',
    });
  });

  it('finds them under contact, customer or guest, and joins first and last name', () => {
    expect(webhookContact({ guest: { mobile: '+919151050709', first_name: 'Asha', last_name: 'Rao' } })).toEqual({
      phone: '+919151050709',
      name: 'Asha Rao',
      email: undefined,
    });
  });

  it('needs a phone', () => {
    expect(webhookContact({ name: 'No phone' })).toBeNull();
  });
});
