// ============================================================
// Welcome email, sent once per person.
//
// Triggered from /auth/callback after a successful sign-in link (the
// first one is normally the sign-up confirmation). "Once" is enforced
// by an atomic claim on profiles.welcome_email_sent_at (migration
// 064): only the request that flips it from NULL sends. People who
// existed before the migration are back-filled, so they never get a
// surprise welcome on their next password reset.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { resolveEmailProvider } from './config';
import { sendEmail, type SendEmailResult } from './send';
import type { EmailProvider } from './providers/types';
import { welcomeEmail } from './templates';

export interface WelcomeTarget {
  userId: string;
  email: string | null | undefined;
  name?: string | null;
}

export async function sendWelcomeEmailOnce(
  db: SupabaseClient,
  target: WelcomeTarget,
  baseUrl: string,
  provider: EmailProvider | null | undefined = undefined,
): Promise<SendEmailResult | { status: 'already_sent' }> {
  // Resolve first so an unconfigured deployment doesn't burn the claim
  // and then never welcome anyone once email is set up.
  const sender = provider === undefined ? await resolveEmailProvider() : provider;
  if (!sender) return { status: 'skipped', reason: 'not_configured' };
  if (!target.email) return { status: 'skipped', reason: 'invalid_recipient' };

  const { data, error } = await db
    .from('profiles')
    .update({ welcome_email_sent_at: new Date().toISOString() })
    .eq('user_id', target.userId)
    .is('welcome_email_sent_at', null)
    .select('user_id, full_name');

  if (error) {
    console.error('[email] welcome claim failed:', error.message);
    return { status: 'failed', error: error.message };
  }
  if (!Array.isArray(data) || data.length === 0) return { status: 'already_sent' };

  const base = baseUrl.replace(/\/+$/, '');
  const result = await sendEmail(
    target.email,
    welcomeEmail({
      name: target.name ?? (data[0].full_name as string | null) ?? null,
      dashboardUrl: `${base}/dashboard`,
      baseUrl: base,
    }),
    { provider: sender },
  );

  if (result.status === 'failed') {
    // Give it back so the next sign-in tries again.
    await db
      .from('profiles')
      .update({ welcome_email_sent_at: null })
      .eq('user_id', target.userId);
  }
  return result;
}

/** Public base URL for links in emails sent from a request handler. */
export function publicBaseUrl(request: Request): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  const host = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  if (host) {
    const proto =
      request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || 'https';
    return `${proto}://${host}`;
  }
  return new URL(request.url).origin;
}
