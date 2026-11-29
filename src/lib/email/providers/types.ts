// ============================================================
// Email provider contract.
//
// Every provider takes the same rendered message and returns the same
// result shape, so the rest of the app never knows which one is in use.
// ============================================================

export type EmailProviderKind = 'resend' | 'ms365';

export const EMAIL_PROVIDER_KINDS: readonly EmailProviderKind[] = ['resend', 'ms365'];

export function isEmailProviderKind(v: unknown): v is EmailProviderKind {
  return v === 'resend' || v === 'ms365';
}

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export type SendEmailResult =
  | { status: 'sent'; id: string | null }
  | { status: 'skipped'; reason: 'not_configured' | 'invalid_recipient' }
  | { status: 'failed'; error: string };

/** Who the email appears to come from, shared by all providers. */
export interface SenderIdentity {
  fromEmail: string;
  fromName: string | null;
  replyTo: string | null;
}

export interface ResendCredentials {
  apiKey: string;
}

export interface Ms365Credentials {
  tenantId: string;
  clientId: string;
  clientSecret: string;
}

export type ProviderConfig =
  | ({ kind: 'resend' } & SenderIdentity & { credentials: ResendCredentials })
  | ({ kind: 'ms365' } & SenderIdentity & { credentials: Ms365Credentials });

export interface EmailProvider {
  kind: EmailProviderKind;
  sender: SenderIdentity;
  send(email: OutgoingEmail): Promise<SendEmailResult>;
}

export type FetchLike = typeof fetch;

export const SEND_TIMEOUT_MS = 10_000;

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Unknown error';
}
