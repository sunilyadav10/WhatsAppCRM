import { describe, expect, it, vi } from 'vitest';

import { isValidEmail, sendEmail } from './send';
import type { EmailProvider } from './providers/types';

const EMAIL = { subject: 'Hi', html: '<p>Hi</p>', text: 'Hi' };

function fakeProvider(result: Awaited<ReturnType<EmailProvider['send']>>): EmailProvider {
  return {
    kind: 'resend',
    sender: { fromEmail: 'no-reply@example.com', fromName: null, replyTo: null },
    send: vi.fn(async () => result),
  };
}

describe('isValidEmail', () => {
  it('accepts normal addresses and rejects junk or header injection', () => {
    expect(isValidEmail('sara@hotel.com')).toBe(true);
    expect(isValidEmail('sara+ops@mail.hotel.co.uk')).toBe(true);
    expect(isValidEmail('sara@hotel')).toBe(false);
    expect(isValidEmail('sara hotel.com')).toBe(false);
    expect(isValidEmail('a@b.co, c@d.co')).toBe(false);
    expect(isValidEmail('a@b.co\nBcc: x@y.z')).toBe(false);
    expect(isValidEmail(`${'a'.repeat(250)}@b.co`)).toBe(false);
    expect(isValidEmail(42)).toBe(false);
  });
});

describe('sendEmail', () => {
  it('skips when no provider is set up', async () => {
    expect(await sendEmail('a@b.co', EMAIL, { provider: null })).toEqual({
      status: 'skipped',
      reason: 'not_configured',
    });
  });

  it('skips an invalid recipient without calling the provider', async () => {
    const p = fakeProvider({ status: 'sent', id: '1' });
    expect(await sendEmail('nope', EMAIL, { provider: p })).toEqual({
      status: 'skipped',
      reason: 'invalid_recipient',
    });
    expect(p.send).not.toHaveBeenCalled();
  });

  it('hands the message to the provider', async () => {
    const p = fakeProvider({ status: 'sent', id: 'em_1' });
    expect(await sendEmail('a@b.co', EMAIL, { provider: p })).toEqual({ status: 'sent', id: 'em_1' });
    expect(p.send).toHaveBeenCalledWith({ to: 'a@b.co', ...EMAIL });
  });

  it('passes failures through without throwing', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const p = fakeProvider({ status: 'failed', error: 'nope' });
    expect(await sendEmail('a@b.co', EMAIL, { provider: p })).toEqual({ status: 'failed', error: 'nope' });
    spy.mockRestore();
  });
});
