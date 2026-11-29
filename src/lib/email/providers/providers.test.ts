import { beforeEach, describe, expect, it, vi } from 'vitest';

import { formatFrom, resendProvider } from './resend';
import { __resetMs365TokenCache, getGraphToken, ms365Provider, validMs365Credentials } from './ms365';

const MSG = { to: 'guest@hotel.com', subject: 'Hi', html: '<p>Hi</p>', text: 'Hi' };
const SENDER = { fromEmail: 'hello@staywise.example', fromName: 'StayLine Support', replyTo: 'help@staywise.example' };
const MS = {
  tenantId: '11111111-2222-3333-4444-555555555555',
  clientId: '66666666-7777-8888-9999-000000000000',
  clientSecret: 'super-secret-value',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

describe('resend provider', () => {
  it('formats the sender and strips unsafe name characters', () => {
    expect(formatFrom(SENDER)).toBe('StayLine Support <hello@staywise.example>');
    expect(formatFrom({ ...SENDER, fromName: 'A "B" <x>' })).toBe('A B x <hello@staywise.example>');
    expect(formatFrom({ ...SENDER, fromName: null })).toBe('hello@staywise.example');
  });

  it('posts with the key, sender and reply-to', async () => {
    const fetchImpl = vi.fn(async () => json({ id: 'em_1' }));
    const res = await resendProvider(SENDER, { apiKey: 're_test123456' }, fetchImpl as unknown as typeof fetch).send(MSG);
    expect(res).toEqual({ status: 'sent', id: 'em_1' });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer re_test123456');
    expect(JSON.parse(init.body as string)).toMatchObject({
      from: 'StayLine Support <hello@staywise.example>',
      to: ['guest@hotel.com'],
      reply_to: 'help@staywise.example',
    });
  });

  it('reports provider errors', async () => {
    const fetchImpl = vi.fn(async () => json({ message: 'Domain not verified' }, 403));
    const res = await resendProvider(SENDER, { apiKey: 're_x' }, fetchImpl as unknown as typeof fetch).send(MSG);
    expect(res).toEqual({ status: 'failed', error: 'Domain not verified' });
  });
});

describe('microsoft 365 provider', () => {
  beforeEach(() => __resetMs365TokenCache());

  it('validates credential shapes', () => {
    expect(validMs365Credentials(MS)).toBe(true);
    expect(validMs365Credentials({ ...MS, tenantId: 'contoso.onmicrosoft.com' })).toBe(true);
    expect(validMs365Credentials({ ...MS, tenantId: '../evil' })).toBe(false);
    expect(validMs365Credentials({ ...MS, clientId: 'abc' })).toBe(false);
    expect(validMs365Credentials({ ...MS, clientSecret: '' })).toBe(false);
  });

  it('gets an app token, caches it, and sends through Graph', async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      void init;
      if (url.includes('login.microsoftonline.com')) return json({ access_token: 'tok', expires_in: 3600 });
      return new Response(null, { status: 202 });
    });
    const p = ms365Provider(SENDER, MS, fetchImpl as unknown as typeof fetch);
    expect(await p.send(MSG)).toEqual({ status: 'sent', id: null });
    expect(await p.send(MSG)).toEqual({ status: 'sent', id: null });

    const urls = fetchImpl.mock.calls.map((c) => c[0] as string);
    expect(urls.filter((u) => u.includes('login.microsoftonline.com'))).toHaveLength(1);
    expect(urls[0]).toBe(`https://login.microsoftonline.com/${MS.tenantId}/oauth2/v2.0/token`);
    expect(urls[1]).toBe('https://graph.microsoft.com/v1.0/users/hello%40staywise.example/sendMail');

    const init = (fetchImpl.mock.calls[1] as unknown[])[1] as RequestInit;
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    const body = JSON.parse(init.body as string);
    expect(body.saveToSentItems).toBe(false);
    expect(body.message.toRecipients).toEqual([{ emailAddress: { address: 'guest@hotel.com' } }]);
    expect(body.message.replyTo).toEqual([{ emailAddress: { address: 'help@staywise.example' } }]);
    expect(body.message.body).toEqual({ contentType: 'HTML', content: '<p>Hi</p>' });
  });

  it('surfaces the first line of an Azure sign-in error', async () => {
    const fetchImpl = vi.fn(async () =>
      json({ error: 'invalid_client', error_description: 'AADSTS7000215: Invalid client secret provided.\r\nTrace ID: x' }, 401),
    );
    await expect(getGraphToken(MS, fetchImpl as unknown as typeof fetch)).rejects.toThrow(
      'AADSTS7000215: Invalid client secret provided.',
    );
    const res = await ms365Provider(SENDER, MS, fetchImpl as unknown as typeof fetch).send(MSG);
    expect(res).toEqual({ status: 'failed', error: 'AADSTS7000215: Invalid client secret provided.' });
  });

  it('reports Graph send errors', async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      void init;
      if (url.includes('login')) return json({ access_token: 'tok', expires_in: 3600 });
      return json({ error: { code: 'ErrorAccessDenied', message: 'Access is denied.' } }, 403);
    });
    const res = await ms365Provider(SENDER, MS, fetchImpl as unknown as typeof fetch).send(MSG);
    expect(res).toEqual({ status: 'failed', error: 'Access is denied.' });
  });
});
