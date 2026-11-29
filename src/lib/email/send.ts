// ============================================================
// Send one transactional email through whichever provider applies
// (see config.ts). Never throws; a deployment with no provider set up
// gets `skipped` and keeps working (invites can still be shared by
// link).
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { resolveEmailProvider } from './config';
import type { EmailProvider, SendEmailResult } from './providers/types';
import type { RenderedEmail } from './templates';

export type { SendEmailResult } from './providers/types';

// Deliberately simple: one @, no spaces, angle brackets, commas or
// quotes, a dot in the domain. Providers validate properly; this only
// stops obvious junk and header-injection characters early.
const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
export const MAX_EMAIL_LEN = 254;

export function isValidEmail(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= MAX_EMAIL_LEN &&
    EMAIL_RE.test(value)
  );
}

export interface SendOptions {
  /** Use this provider instead of resolving one. */
  provider?: EmailProvider | null;
  /** Resolve the account's own provider first (needs `db`). */
  accountId?: string;
  db?: SupabaseClient;
}

export async function sendEmail(
  to: string,
  email: RenderedEmail,
  opts: SendOptions = {},
): Promise<SendEmailResult> {
  if (!isValidEmail(to)) return { status: 'skipped', reason: 'invalid_recipient' };
  const provider =
    opts.provider !== undefined
      ? opts.provider
      : await resolveEmailProvider({ db: opts.db, accountId: opts.accountId });
  if (!provider) return { status: 'skipped', reason: 'not_configured' };

  const result = await provider.send({ to, ...email });
  if (result.status === 'failed') {
    console.error(`[email] ${provider.kind} send failed:`, result.error);
  }
  return result;
}
