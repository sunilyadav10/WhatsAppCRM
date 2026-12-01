import { describe, expect, it } from 'vitest';

import { credentialHints, describeDefaultSender, maskSecret, mergeCredentials, parseProviderInput } from './settings';

const MS = {
  tenantId: '11111111-2222-3333-4444-555555555555',
  clientId: '66666666-7777-8888-9999-000000000000',
  clientSecret: 'super-secret-value',
};

describe('parseProviderInput', () => {
  it('accepts a full Microsoft 365 setup', () => {
    const r = parseProviderInput({ provider: 'ms365', fromEmail: ' hello@a.co ', fromName: 'Support', credentials: MS });
    expect(r).toEqual({
      ok: true,
      value: { provider: 'ms365', fromEmail: 'hello@a.co', fromName: 'Support', replyTo: null, enabled: true, credentials: MS },
    });
  });

  it('rejects unknown providers and bad addresses', () => {
    expect(parseProviderInput({ provider: 'smtp', fromEmail: 'a@b.co' }).ok).toBe(false);
    expect(parseProviderInput({ provider: 'resend', fromEmail: 'nope' }).ok).toBe(false);
    expect(parseProviderInput({ provider: 'resend', fromEmail: 'a@b.co', replyTo: 'x' }).ok).toBe(false);
  });

  it('drops empty secrets and fields from the other provider', () => {
    const r = parseProviderInput({ provider: 'resend', fromEmail: 'a@b.co', credentials: { apiKey: '  ', clientSecret: 'x' } });
    expect(r.ok && r.value.credentials).toEqual({});
  });

  it('strips header characters from the sender name', () => {
    const r = parseProviderInput({ provider: 'resend', fromEmail: 'a@b.co', fromName: 'A\r\nBcc: <x>' });
    expect(r.ok && r.value.fromName).toBe('ABcc: x');
  });
});

describe('mergeCredentials', () => {
  it('keeps saved secrets when fields are left empty', () => {
    const r = mergeCredentials('ms365', { tenantId: MS.tenantId }, { provider: 'ms365', credentials: MS });
    expect(r).toEqual({ ok: true, credentials: MS });
  });

  it('does not carry secrets across providers', () => {
    const r = mergeCredentials('resend', {}, { provider: 'ms365', credentials: MS });
    expect(r.ok).toBe(false);
  });

  it('checks the Resend key shape', () => {
    expect(mergeCredentials('resend', { apiKey: 'sk_live_x' }, null).ok).toBe(false);
    expect(mergeCredentials('resend', { apiKey: 're_abcdefgh123' }, null)).toEqual({ ok: true, credentials: { apiKey: 're_abcdefgh123' } });
  });
});

describe('hints', () => {
  it('never reveals more than the last four characters', () => {
    expect(maskSecret('re_abcdefgh123')).toBe('••••h123');
    expect(maskSecret('abc')).toBe('••••');
    expect(credentialHints('ms365', MS)).toEqual({ tenantId: MS.tenantId, clientId: MS.clientId, clientSecret: '••••alue' });
  });
});

describe('describeDefaultSender', () => {
  it('shows addresses and IDs but masks the secret', () => {
    const d = describeDefaultSender({
      kind: 'ms365',
      fromEmail: 'hello@a.co',
      fromName: 'Support',
      replyTo: null,
      credentials: MS,
    });
    expect(d).toEqual({
      provider: 'ms365',
      providerLabel: 'Microsoft 365',
      fromEmail: 'hello@a.co',
      fromName: 'Support',
      replyTo: null,
      credentials: { tenantId: MS.tenantId, clientId: MS.clientId, clientSecret: '••••alue' },
    });
    expect(JSON.stringify(d)).not.toContain(MS.clientSecret);
  });

  it('masks a Resend key', () => {
    const d = describeDefaultSender({
      kind: 'resend',
      fromEmail: 'hello@a.co',
      fromName: 'Support',
      replyTo: 'r@a.co',
      credentials: { apiKey: 're_abcdefgh1234' },
    });
    expect(d.credentials).toEqual({ apiKey: '••••1234' });
  });
});
