import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: (s: string) => s.replace(/^enc:/, ''),
}));

import { configFromRow, envProviderConfig, parseFrom } from './config';

const MS = {
  MS365_TENANT_ID: '11111111-2222-3333-4444-555555555555',
  MS365_CLIENT_ID: '66666666-7777-8888-9999-000000000000',
  MS365_CLIENT_SECRET: 'secret',
  MS365_SENDER_EMAIL: 'hello@staywise.example',
};

describe('parseFrom', () => {
  it('splits a display name from the address', () => {
    expect(parseFrom('StayLine <no-reply@a.co>')).toEqual({ email: 'no-reply@a.co', name: 'StayLine' });
    expect(parseFrom('"Stay Line" <x@a.co>')).toEqual({ email: 'x@a.co', name: 'Stay Line' });
    expect(parseFrom('x@a.co')).toEqual({ email: 'x@a.co', name: null });
    expect(parseFrom(undefined)).toBeNull();
  });
});

describe('envProviderConfig', () => {
  it('is null with nothing set', () => {
    expect(envProviderConfig({})).toBeNull();
  });

  it('prefers Microsoft 365 when it is fully set, using its mailbox as sender', () => {
    const cfg = envProviderConfig({ ...MS, RESEND_API_KEY: 're_x', EMAIL_FROM_NAME: 'StayLine Support' });
    expect(cfg).toMatchObject({
      kind: 'ms365',
      fromEmail: 'hello@staywise.example',
      fromName: 'StayLine Support',
    });
  });

  it('uses Resend when only its key is set', () => {
    const cfg = envProviderConfig({ RESEND_API_KEY: 're_x', EMAIL_FROM: 'StayLine <no-reply@a.co>' });
    expect(cfg).toMatchObject({ kind: 'resend', fromEmail: 'no-reply@a.co', fromName: 'StayLine', credentials: { apiKey: 're_x' } });
  });

  it('honours EMAIL_PROVIDER and EMAIL_FROM over the mailbox', () => {
    const cfg = envProviderConfig({ ...MS, RESEND_API_KEY: 're_x', EMAIL_PROVIDER: 'resend', EMAIL_FROM: 'a@b.co' });
    expect(cfg).toMatchObject({ kind: 'resend', fromEmail: 'a@b.co' });
  });

  it('is null when Resend has no sender address', () => {
    expect(envProviderConfig({ RESEND_API_KEY: 're_x' })).toBeNull();
  });

  it('is null when MS365 is chosen but incomplete', () => {
    expect(envProviderConfig({ EMAIL_PROVIDER: 'ms365', MS365_SENDER_EMAIL: 'a@b.co' })).toBeNull();
  });
});

describe('configFromRow', () => {
  const row = {
    provider: 'resend',
    from_email: 'a@b.co',
    from_name: null,
    reply_to: null,
    enabled: true,
    credentials_encrypted: 'enc:{"apiKey":"re_abc"}',
  };

  it('decrypts saved credentials', () => {
    expect(configFromRow(row)).toMatchObject({ kind: 'resend', credentials: { apiKey: 're_abc' } });
  });

  it('is null for unreadable or incomplete secrets', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(configFromRow({ ...row, credentials_encrypted: 'enc:not-json' })).toBeNull();
    expect(configFromRow({ ...row, provider: 'ms365' })).toBeNull();
    expect(configFromRow({ ...row, provider: 'smtp' })).toBeNull();
    spy.mockRestore();
  });
});
