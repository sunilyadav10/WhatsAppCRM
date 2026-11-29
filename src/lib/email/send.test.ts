import { describe, expect, it, vi } from 'vitest';

import { emailConfigured, isValidEmail, sendEmail } from './send';

const EMAIL = { subject: 'Hi', html: '<p>Hi</p>', text: 'Hi' };
const ENV = {
  RESEND_API_KEY: 're_test',
  EMAIL_FROM: 'StayLine <no-reply@example.com>',
  EMAIL_REPLY_TO: 'help@example.com',
};

function okFetch(body: unknown = { id: 'em_1' }, status = 200) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
}

describe('emailConfigured', () => {
  it('needs both key and sender', () => {
    expect(emailConfigured(ENV)).toBe(true);
    expect(emailConfigured({ RESEND_API_KEY: 're_x' })).toBe(false);
    expect(emailConfigured({ EMAIL_FROM: 'a@b.co' })).toBe(false);
    expect(emailConfigured({ RESEND_API_KEY: ' ', EMAIL_FROM: 'a@b.co' })).toBe(false);
  });
});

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
  it('skips without config and never calls the network', async () => {
    const fetchImpl = okFetch();
    const res = await sendEmail('a@b.co', EMAIL, { env: {}, fetchImpl });
    expect(res).toEqual({ status: 'skipped', reason: 'not_configured' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('skips an invalid recipient', async () => {
    const fetchImpl = okFetch();
    const res = await sendEmail('nope', EMAIL, { env: ENV, fetchImpl });
    expect(res).toEqual({ status: 'skipped', reason: 'invalid_recipient' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('posts to Resend with auth, sender and reply-to', async () => {
    const fetchImpl = okFetch();
    const res = await sendEmail('a@b.co', EMAIL, { env: ENV, fetchImpl });
    expect(res).toEqual({ status: 'sent', id: 'em_1' });
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.headers.Authorization).toBe('Bearer re_test');
    expect(JSON.parse(init.body)).toEqual({
      from: ENV.EMAIL_FROM,
      to: ['a@b.co'],
      subject: 'Hi',
      html: '<p>Hi</p>',
      text: 'Hi',
      reply_to: 'help@example.com',
    });
  });

  it('reports provider errors without throwing', async () => {
    const fetchImpl = okFetch({ message: 'Domain not verified' }, 403);
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await sendEmail('a@b.co', EMAIL, { env: ENV, fetchImpl });
    expect(res).toEqual({ status: 'failed', error: 'Domain not verified' });
    spy.mockRestore();
  });

  it('reports network errors without throwing', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('ECONNRESET');
    }) as unknown as typeof fetch;
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await sendEmail('a@b.co', EMAIL, { env: ENV, fetchImpl });
    expect(res).toEqual({ status: 'failed', error: 'ECONNRESET' });
    spy.mockRestore();
  });
});
