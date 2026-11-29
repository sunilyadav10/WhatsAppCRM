// Resend (resend.com) REST API. Plain fetch, no SDK.

import {
  SEND_TIMEOUT_MS,
  errorMessage,
  type EmailProvider,
  type FetchLike,
  type OutgoingEmail,
  type ResendCredentials,
  type SendEmailResult,
  type SenderIdentity,
} from './types';

const ENDPOINT = 'https://api.resend.com/emails';

/** `Name <addr>` when a display name is set, otherwise the address. */
export function formatFrom(sender: SenderIdentity): string {
  const name = sender.fromName?.replace(/["<>\r\n]/g, '').trim();
  return name ? `${name} <${sender.fromEmail}>` : sender.fromEmail;
}

export function resendProvider(
  sender: SenderIdentity,
  credentials: ResendCredentials,
  fetchImpl: FetchLike = fetch,
): EmailProvider {
  return {
    kind: 'resend',
    sender,
    async send(email: OutgoingEmail): Promise<SendEmailResult> {
      const body: Record<string, unknown> = {
        from: formatFrom(sender),
        to: [email.to],
        subject: email.subject,
        html: email.html,
        text: email.text,
      };
      if (sender.replyTo) body.reply_to = sender.replyTo;
      try {
        const res = await fetchImpl(ENDPOINT, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${credentials.apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        });
        const payload = (await res.json().catch(() => null)) as
          | { id?: string; message?: string; name?: string }
          | null;
        if (!res.ok) {
          return {
            status: 'failed',
            error: payload?.message || payload?.name || `Resend returned HTTP ${res.status}`,
          };
        }
        return { status: 'sent', id: payload?.id ?? null };
      } catch (err) {
        return { status: 'failed', error: errorMessage(err) };
      }
    },
  };
}
