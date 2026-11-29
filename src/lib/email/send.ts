// ============================================================
// Transactional email sender (Resend REST API).
//
// Plain fetch rather than the Resend SDK: one endpoint, no new
// dependency. Configured entirely by env:
//
//   RESEND_API_KEY   sending-only key from resend.com
//   EMAIL_FROM       e.g. "StayLine <no-reply@staywiseconsulting.com>"
//   EMAIL_REPLY_TO   optional, where replies go
//
// When the key or sender is missing, sending is a no-op that reports
// `skipped`, so a deployment without email keeps working (invites can
// still be shared by link). Never throws; callers decide whether a
// failure matters.
// ============================================================

import type { RenderedEmail } from './templates';

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const SEND_TIMEOUT_MS = 10_000;

export type SendEmailResult =
  | { status: 'sent'; id: string | null }
  | { status: 'skipped'; reason: 'not_configured' | 'invalid_recipient' }
  | { status: 'failed'; error: string };

type EmailEnv = {
  [key: string]: string | undefined;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  EMAIL_REPLY_TO?: string;
};

export function emailConfigured(env: EmailEnv = process.env): boolean {
  return Boolean(env.RESEND_API_KEY?.trim() && env.EMAIL_FROM?.trim());
}

// Deliberately simple: one @, no spaces or angle brackets, a dot in the
// domain. Resend validates properly; this only stops obvious junk and
// header-injection characters before they leave the server.
const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
export const MAX_EMAIL_LEN = 254;

export function isValidEmail(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= MAX_EMAIL_LEN &&
    EMAIL_RE.test(value)
  );
}

export async function sendEmail(
  to: string,
  email: RenderedEmail,
  options: { env?: EmailEnv; fetchImpl?: typeof fetch } = {},
): Promise<SendEmailResult> {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;

  if (!emailConfigured(env)) return { status: 'skipped', reason: 'not_configured' };
  if (!isValidEmail(to)) return { status: 'skipped', reason: 'invalid_recipient' };

  const body: Record<string, unknown> = {
    from: env.EMAIL_FROM!.trim(),
    to: [to],
    subject: email.subject,
    html: email.html,
    text: email.text,
  };
  const replyTo = env.EMAIL_REPLY_TO?.trim();
  if (replyTo) body.reply_to = replyTo;

  try {
    const res = await fetchImpl(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY!.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    const payload = (await res.json().catch(() => null)) as
      | { id?: string; message?: string; name?: string }
      | null;
    if (!res.ok) {
      const error = payload?.message || payload?.name || `HTTP ${res.status}`;
      console.error('[email] send failed:', error);
      return { status: 'failed', error };
    }
    return { status: 'sent', id: payload?.id ?? null };
  } catch (err) {
    const error = err instanceof Error ? err.message : 'Unknown error';
    console.error('[email] send failed:', error);
    return { status: 'failed', error };
  }
}
