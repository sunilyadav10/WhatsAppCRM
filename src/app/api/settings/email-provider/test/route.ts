// ============================================================
// POST /api/settings/email-provider/test  (admin+)
//
// Sends a test email to the signed-in admin through whichever
// provider is active for the account, and stores the result on the
// account's own provider row, or in email_default_checks when the
// deployment default is in use, so the card can show Working / Not
// working and when it was last tested on the next visit.
// ============================================================

import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { resolveEmailProvider, accountProviderConfig } from '@/lib/email/config';
import { sendEmail } from '@/lib/email/send';
import { PROVIDER_LABELS } from '@/lib/email/settings';
import { testEmail } from '@/lib/email/templates';
import { publicBaseUrl } from '@/lib/email/welcome';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('admin');
    // Each press sends a real email: keep it to a handful a minute.
    const limit = checkRateLimit(`admin:emailTest:${ctx.userId}`, { limit: 5, windowMs: 60_000 });
    if (!limit.success) return rateLimitResponse(limit);

    const { data: auth } = await ctx.supabase.auth.getUser();
    const to = auth?.user?.email;
    if (!to) {
      return NextResponse.json({ error: 'Your login has no email address to send the test to.' }, { status: 400 });
    }

    const own = await accountProviderConfig(ctx.supabase, ctx.accountId);
    const provider = await resolveEmailProvider({ db: ctx.supabase, accountId: ctx.accountId });
    if (!provider) {
      return NextResponse.json(
        { status: 'not_configured', error: 'No email provider is set up yet.' },
        { status: 400 },
      );
    }

    const result = await sendEmail(
      to,
      testEmail({ providerLabel: PROVIDER_LABELS[provider.kind], baseUrl: publicBaseUrl(request) }),
      { provider },
    );
    const ok = result.status === 'sent';
    const error = result.status === 'failed' ? result.error : result.status === 'skipped' ? result.reason : null;
    const checkedAt = new Date().toISOString();

    if (!own) {
      const { error: saveErr } = await ctx.supabase.from('email_default_checks').upsert(
        {
          account_id: ctx.accountId,
          from_email: provider.sender.fromEmail,
          last_check_at: checkedAt,
          last_check_status: ok ? 'working' : 'broken',
          last_check_error: ok ? null : (error ?? '').slice(0, 500),
        },
        { onConflict: 'account_id' },
      );
      if (saveErr) console.error('[email test] could not store result', saveErr.message);
    } else {
      await ctx.supabase
        .from('email_provider_configs')
        .update({
          last_check_at: checkedAt,
          last_check_status: ok ? 'working' : 'broken',
          last_check_error: ok ? null : (error ?? '').slice(0, 500),
        })
        .eq('account_id', ctx.accountId);
    }

    return NextResponse.json({
      status: ok ? 'working' : 'broken',
      to,
      provider: provider.kind,
      source: own ? 'own' : 'fallback',
      checkedAt,
      error,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
