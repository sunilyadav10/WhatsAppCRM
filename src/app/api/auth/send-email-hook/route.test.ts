import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ send: vi.fn() }));

vi.mock('@/lib/email/config', () => ({
  resolveEmailProvider: async () => ({
    kind: 'ms365',
    sender: { fromEmail: 'hello@a.co', fromName: null, replyTo: null },
    send: mocks.send,
  }),
}));

import { POST } from './route';

const KEY = Buffer.from('hook-key-for-tests-0123456789');

function req(body: string, key = KEY) {
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = createHmac('sha256', key).update(`m1.${ts}.${body}`).digest('base64');
  return new Request('http://localhost/api/auth/send-email-hook', {
    method: 'POST',
    body,
    headers: { 'webhook-id': 'm1', 'webhook-timestamp': ts, 'webhook-signature': `v1,${sig}` },
  });
}

const PAYLOAD = JSON.stringify({
  user: { email: 'sara@hotel.com' },
  email_data: { email_action_type: 'recovery', token_hash: 'h1', redirect_to: 'https://app.example.com/auth/callback' },
});

describe('POST /api/auth/send-email-hook', () => {
  beforeEach(() => {
    vi.stubEnv('SEND_EMAIL_HOOK_SECRET', `v1,whsec_${KEY.toString('base64')}`);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://proj.supabase.co');
    mocks.send.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  it('rejects an unsigned request', async () => {
    const res = await POST(req(PAYLOAD, Buffer.from('wrong')));
    expect(res.status).toBe(401);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('sends the branded email and answers {}', async () => {
    mocks.send.mockResolvedValue({ status: 'sent', id: null });
    const res = await POST(req(PAYLOAD));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({});
    const [msg] = mocks.send.mock.calls[0];
    expect(msg.to).toBe('sara@hotel.com');
    expect(msg.subject).toBe('Reset your StayLine password');
  });

  it('answers with a hook error when the provider fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.send.mockResolvedValue({ status: 'failed', error: 'Access is denied.' });
    const res = await POST(req(PAYLOAD));
    expect(res.status).toBe(502);
    expect((await res.json()).error.message).toContain('Access is denied.');
  });
});
