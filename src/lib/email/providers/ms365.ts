// Microsoft 365 through Microsoft Graph (an Azure app registration).
//
// Client-credentials flow: the app needs the Microsoft Graph
// *application* permission Mail.Send with admin consent, and sends as
// the mailbox in `fromEmail`. Exchange can (and should) restrict the
// app to that one mailbox with an application access policy.

import {
  SEND_TIMEOUT_MS,
  errorMessage,
  type EmailProvider,
  type FetchLike,
  type Ms365Credentials,
  type OutgoingEmail,
  type SendEmailResult,
  type SenderIdentity,
} from './types';

const GRAPH = 'https://graph.microsoft.com/v1.0';

type CachedToken = { token: string; expiresAt: number };
const tokenCache = new Map<string, CachedToken>();

export function __resetMs365TokenCache() {
  tokenCache.clear();
}

const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Tenant can be a GUID or a verified domain (contoso.onmicrosoft.com).
const TENANT_RE = /^([0-9a-f-]{36}|[a-z0-9.-]+\.[a-z]{2,})$/i;

export function validMs365Credentials(c: Partial<Ms365Credentials>): boolean {
  return Boolean(
    c.tenantId && TENANT_RE.test(c.tenantId) &&
      c.clientId && GUID_RE.test(c.clientId) &&
      c.clientSecret && c.clientSecret.length >= 8,
  );
}

/** Get (and cache) an app-only Graph token. Throws with Azure's message. */
export async function getGraphToken(
  credentials: Ms365Credentials,
  fetchImpl: FetchLike = fetch,
  now: () => number = Date.now,
): Promise<string> {
  if (!TENANT_RE.test(credentials.tenantId)) throw new Error('Tenant ID is not valid');
  const cacheKey = `${credentials.tenantId}:${credentials.clientId}:${credentials.clientSecret.slice(-6)}`;
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt > now()) return cached.token;

  const res = await fetchImpl(
    `https://login.microsoftonline.com/${encodeURIComponent(credentials.tenantId)}/oauth2/v2.0/token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: credentials.clientId,
        client_secret: credentials.clientSecret,
        scope: 'https://graph.microsoft.com/.default',
      }).toString(),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    },
  );
  const payload = (await res.json().catch(() => null)) as
    | { access_token?: string; expires_in?: number; error?: string; error_description?: string }
    | null;
  if (!res.ok || !payload?.access_token) {
    // Azure descriptions start with an AADSTS code and a sentence;
    // keep the first line, the rest is trace ids.
    const desc = payload?.error_description?.split(/\r?\n/)[0];
    throw new Error(desc || payload?.error || `Microsoft sign-in returned HTTP ${res.status}`);
  }
  const ttl = Math.max(60, (payload.expires_in ?? 3600) - 120) * 1000;
  tokenCache.set(cacheKey, { token: payload.access_token, expiresAt: now() + ttl });
  return payload.access_token;
}

export function ms365Provider(
  sender: SenderIdentity,
  credentials: Ms365Credentials,
  fetchImpl: FetchLike = fetch,
): EmailProvider {
  return {
    kind: 'ms365',
    sender,
    async send(email: OutgoingEmail): Promise<SendEmailResult> {
      try {
        const token = await getGraphToken(credentials, fetchImpl);
        const message: Record<string, unknown> = {
          subject: email.subject,
          body: { contentType: 'HTML', content: email.html },
          toRecipients: [{ emailAddress: { address: email.to } }],
        };
        if (sender.fromName) {
          message.from = { emailAddress: { address: sender.fromEmail, name: sender.fromName } };
        }
        if (sender.replyTo) {
          message.replyTo = [{ emailAddress: { address: sender.replyTo } }];
        }
        const res = await fetchImpl(
          `${GRAPH}/users/${encodeURIComponent(sender.fromEmail)}/sendMail`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ message, saveToSentItems: false }),
            signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
          },
        );
        if (res.status === 202 || res.ok) return { status: 'sent', id: null };
        const payload = (await res.json().catch(() => null)) as
          | { error?: { code?: string; message?: string } }
          | null;
        return {
          status: 'failed',
          error: payload?.error?.message || payload?.error?.code || `Microsoft Graph returned HTTP ${res.status}`,
        };
      } catch (err) {
        return { status: 'failed', error: errorMessage(err) };
      }
    },
  };
}
