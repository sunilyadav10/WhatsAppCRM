// ============================================================
// Shapes and validation for the Settings > Email card.
//
// Secrets go in, never come out: the API returns only a masked hint
// (last four characters) so an admin can tell which key is saved.
// ============================================================

import { isValidEmail } from './send';
import { validMs365Credentials } from './providers/ms365';
import { isEmailProviderKind, type EmailProviderKind, type ProviderConfig } from './providers/types';

export const PROVIDER_LABELS: Record<EmailProviderKind, string> = {
  ms365: 'Microsoft 365',
  resend: 'Resend',
};

export function maskSecret(secret: string | undefined | null): string | null {
  if (!secret) return null;
  return secret.length <= 4 ? '••••' : `••••${secret.slice(-4)}`;
}

export interface EmailProviderInput {
  provider: EmailProviderKind;
  fromEmail: string;
  fromName: string | null;
  replyTo: string | null;
  enabled: boolean;
  /** New secrets. A missing or empty field keeps the saved value. */
  credentials: Record<string, string>;
}

const MAX_NAME = 80;

export type ParseResult =
  | { ok: true; value: EmailProviderInput }
  | { ok: false; error: string };

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

export function parseProviderInput(body: unknown): ParseResult {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!isEmailProviderKind(b.provider)) return { ok: false, error: 'Choose Microsoft 365 or Resend.' };
  const fromEmail = str(b.fromEmail);
  if (!isValidEmail(fromEmail)) return { ok: false, error: 'Enter a valid sender address.' };
  const replyTo = str(b.replyTo) || null;
  if (replyTo && !isValidEmail(replyTo)) return { ok: false, error: 'Enter a valid reply-to address, or leave it empty.' };
  const fromName = str(b.fromName).replace(/[\r\n<>"]/g, '') || null;
  if (fromName && fromName.length > MAX_NAME) return { ok: false, error: `Sender name must be ${MAX_NAME} characters or fewer.` };

  const raw = (b.credentials ?? {}) as Record<string, unknown>;
  const keys = b.provider === 'ms365' ? ['tenantId', 'clientId', 'clientSecret'] : ['apiKey'];
  const credentials: Record<string, string> = {};
  for (const k of keys) {
    const val = str(raw[k]);
    if (val) credentials[k] = val;
  }
  return {
    ok: true,
    value: {
      provider: b.provider,
      fromEmail,
      fromName,
      replyTo,
      enabled: b.enabled !== false,
      credentials,
    },
  };
}

/**
 * Merge new secrets over the saved ones (same provider only) and check
 * the result is complete. Returns the merged secrets or an error.
 */
export function mergeCredentials(
  provider: EmailProviderKind,
  incoming: Record<string, string>,
  saved: { provider: string; credentials: Record<string, string> } | null,
): { ok: true; credentials: Record<string, string> } | { ok: false; error: string } {
  const base = saved && saved.provider === provider ? saved.credentials : {};
  const merged = { ...base, ...incoming };
  if (provider === 'ms365') {
    if (!validMs365Credentials(merged)) {
      return { ok: false, error: 'Enter the tenant ID, client (application) ID and client secret from your Azure app.' };
    }
    return { ok: true, credentials: { tenantId: merged.tenantId, clientId: merged.clientId, clientSecret: merged.clientSecret } };
  }
  if (!merged.apiKey || !/^re_[A-Za-z0-9_]{8,}$/.test(merged.apiKey)) {
    return { ok: false, error: 'Enter a Resend API key (it starts with re_).' };
  }
  return { ok: true, credentials: { apiKey: merged.apiKey } };
}

export function credentialHints(provider: string, creds: Record<string, string>) {
  if (provider === 'ms365') {
    return {
      tenantId: creds.tenantId ?? null,
      clientId: creds.clientId ?? null,
      clientSecret: maskSecret(creds.clientSecret),
    };
  }
  return { apiKey: maskSecret(creds.apiKey) };
}

/**
 * What the Settings card may show about the deployment default sender
 * (from the environment): addresses and IDs in full, secrets masked.
 */
export function describeDefaultSender(cfg: ProviderConfig) {
  return {
    provider: cfg.kind,
    providerLabel: PROVIDER_LABELS[cfg.kind],
    fromEmail: cfg.fromEmail,
    fromName: cfg.fromName,
    replyTo: cfg.replyTo,
    credentials: credentialHints(cfg.kind, cfg.credentials as unknown as Record<string, string>),
  };
}
