// ============================================================
// Which email provider sends a given email.
//
//   1. The account's own provider (Settings > Email), when saved and
//      enabled. Used for that account's emails (team invites).
//   2. The deployment default from the environment. Used for
//      everything else, including Supabase Auth emails via the
//      send-email hook.
//
// Environment (deployment default):
//
//   EMAIL_PROVIDER     optional: "ms365" or "resend". Without it, MS365
//                      wins when its four values are set, else Resend.
//   EMAIL_FROM         sender address, or "Name <address>"
//   EMAIL_FROM_NAME    display name (default: the product name)
//   EMAIL_REPLY_TO     optional
//   RESEND_API_KEY
//   MS365_TENANT_ID, MS365_CLIENT_ID, MS365_CLIENT_SECRET,
//   MS365_SENDER_EMAIL (used as the sender when EMAIL_FROM is unset)
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { BRAND } from '@/lib/brand';
import { decrypt } from '@/lib/whatsapp/encryption';
import { ms365Provider } from './providers/ms365';
import { resendProvider } from './providers/resend';
import {
  isEmailProviderKind,
  type EmailProvider,
  type FetchLike,
  type ProviderConfig,
  type SenderIdentity,
} from './providers/types';

type Env = Record<string, string | undefined>;

const v = (env: Env, k: string) => env[k]?.trim() || undefined;

/** Split `Name <addr>` into its parts; a bare address has no name. */
export function parseFrom(raw: string | undefined): { email: string; name: string | null } | null {
  if (!raw) return null;
  const m = raw.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) return { email: m[2].trim(), name: m[1].trim() || null };
  return { email: raw.trim(), name: null };
}

export function envProviderConfig(env: Env = process.env): ProviderConfig | null {
  const ms365 = {
    tenantId: v(env, 'MS365_TENANT_ID'),
    clientId: v(env, 'MS365_CLIENT_ID'),
    clientSecret: v(env, 'MS365_CLIENT_SECRET'),
  };
  const ms365Ready = Boolean(ms365.tenantId && ms365.clientId && ms365.clientSecret);
  const resendKey = v(env, 'RESEND_API_KEY');

  const explicit = v(env, 'EMAIL_PROVIDER')?.toLowerCase();
  const kind = isEmailProviderKind(explicit)
    ? explicit
    : ms365Ready
      ? 'ms365'
      : resendKey
        ? 'resend'
        : null;
  if (!kind) return null;

  const from = parseFrom(v(env, 'EMAIL_FROM')) ??
    (kind === 'ms365' ? parseFrom(v(env, 'MS365_SENDER_EMAIL')) : null);
  if (!from) return null;

  const sender: SenderIdentity = {
    fromEmail: from.email,
    fromName: v(env, 'EMAIL_FROM_NAME') ?? from.name ?? BRAND.name,
    replyTo: v(env, 'EMAIL_REPLY_TO') ?? null,
  };

  if (kind === 'ms365') {
    if (!ms365Ready) return null;
    return {
      kind,
      ...sender,
      credentials: {
        tenantId: ms365.tenantId!,
        clientId: ms365.clientId!,
        clientSecret: ms365.clientSecret!,
      },
    };
  }
  if (!resendKey) return null;
  return { kind, ...sender, credentials: { apiKey: resendKey } };
}

export function providerFromConfig(cfg: ProviderConfig, fetchImpl?: FetchLike): EmailProvider {
  const sender = { fromEmail: cfg.fromEmail, fromName: cfg.fromName, replyTo: cfg.replyTo };
  return cfg.kind === 'ms365'
    ? ms365Provider(sender, cfg.credentials, fetchImpl)
    : resendProvider(sender, cfg.credentials, fetchImpl);
}

export interface AccountEmailRow {
  provider: string;
  from_email: string;
  from_name: string | null;
  reply_to: string | null;
  credentials_encrypted: string;
  enabled: boolean;
}

/** Decrypt a stored row into a config. Null if unusable. */
export function configFromRow(row: AccountEmailRow): ProviderConfig | null {
  if (!isEmailProviderKind(row.provider)) return null;
  let creds: Record<string, string>;
  try {
    creds = JSON.parse(decrypt(row.credentials_encrypted));
  } catch {
    console.error('[email] stored provider credentials could not be decrypted');
    return null;
  }
  const sender = {
    fromEmail: row.from_email,
    fromName: row.from_name,
    replyTo: row.reply_to,
  };
  if (row.provider === 'ms365') {
    if (!creds.tenantId || !creds.clientId || !creds.clientSecret) return null;
    return {
      kind: 'ms365',
      ...sender,
      credentials: { tenantId: creds.tenantId, clientId: creds.clientId, clientSecret: creds.clientSecret },
    };
  }
  if (!creds.apiKey) return null;
  return { kind: 'resend', ...sender, credentials: { apiKey: creds.apiKey } };
}

export const ACCOUNT_EMAIL_COLUMNS =
  'provider, from_email, from_name, reply_to, credentials_encrypted, enabled';

export async function accountProviderConfig(
  db: SupabaseClient,
  accountId: string,
): Promise<ProviderConfig | null> {
  const { data, error } = await db
    .from('email_provider_configs')
    .select(ACCOUNT_EMAIL_COLUMNS)
    .eq('account_id', accountId)
    .maybeSingle();
  if (error || !data || !data.enabled) return null;
  return configFromRow(data as AccountEmailRow);
}

/**
 * The provider to use: the account's own when given and enabled,
 * otherwise the deployment default. Null when neither is set up.
 */
export async function resolveEmailProvider(
  opts: { db?: SupabaseClient; accountId?: string; env?: Env } = {},
): Promise<EmailProvider | null> {
  if (opts.db && opts.accountId) {
    const own = await accountProviderConfig(opts.db, opts.accountId);
    if (own) return providerFromConfig(own);
  }
  const fallback = envProviderConfig(opts.env);
  return fallback ? providerFromConfig(fallback) : null;
}
