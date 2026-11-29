import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { setContactConsent } from '@/lib/consent/apply';
import { getT } from '@/lib/i18n/translate';

const t = getT('Api');

/**
 * POST /api/contacts/:id/consent  { action: 'opt_out' | 'opt_in' }
 *
 * An agent records a customer's marketing choice by hand, for example
 * when the customer asked on a call. Returns the contact's consent
 * fields after the change.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireRole('agent');
    const { id: contactId } = await params;
    const body = (await request.json().catch(() => null)) as { action?: unknown } | null;
    const action = body?.action;
    if (action !== 'opt_out' && action !== 'opt_in') {
      return NextResponse.json({ error: t('consent.invalidAction') }, { status: 400 });
    }

    await setContactConsent(ctx.supabase, ctx.accountId, contactId, action, 'agent');

    const { data, error } = await ctx.supabase
      .from('contacts')
      .select('id, opted_out_at, consent_source, consent_updated_at')
      .eq('id', contactId)
      .eq('account_id', ctx.accountId)
      .maybeSingle();
    if (error) throw error;
    if (!data) {
      return NextResponse.json({ error: t('consent.contactNotFound') }, { status: 404 });
    }
    return NextResponse.json({ ok: true, contact: data });
  } catch (error) {
    return toErrorResponse(error);
  }
}
