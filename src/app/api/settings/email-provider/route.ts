// ============================================================
// /api/settings/email-provider  (admin+)
//
//   GET    the account's own provider and the deployment default
//          (addresses and IDs shown, secrets masked) and which one is
//          active.
//   PUT    save or replace the account's own provider. Empty secret
//          fields keep the saved value, so an admin can change the
//          sender name without re-entering the key.
//   DELETE remove it; the deployment default takes over.
// ============================================================

import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { envProviderConfig } from '@/lib/email/config';
import {
  PROVIDER_LABELS,
  credentialHints,
  describeDefaultSender,
  mergeCredentials,
  parseProviderInput,
} from '@/lib/email/settings';
import { decrypt, encrypt } from '@/lib/whatsapp/encryption';
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const COLUMNS =
  'provider, from_email, from_name, reply_to, credentials_encrypted, enabled, last_check_at, last_check_status, last_check_error, updated_at';

function readSecrets(encrypted: string | null | undefined): Record<string, string> {
  if (!encrypted) return {};
  try {
    return JSON.parse(decrypt(encrypted)) as Record<string, string>;
  } catch {
    return {};
  }
}

export async function GET() {
  try {
    const ctx = await requireRole('admin');
    const { data, error } = await ctx.supabase
      .from('email_provider_configs')
      .select(COLUMNS)
      .eq('account_id', ctx.accountId)
      .maybeSingle();
    if (error) {
      console.error('[GET /api/settings/email-provider]', error.message);
      return NextResponse.json({ error: 'Could not load email settings.' }, { status: 500 });
    }

    const fallback = envProviderConfig();
    // Last test of the default sender, when it is the one in use. A
    // result for a different address (env changed since) is ignored.
    const { data: defaultCheck } = fallback
      ? await ctx.supabase
          .from('email_default_checks')
          .select('from_email, last_check_at, last_check_status, last_check_error')
          .eq('account_id', ctx.accountId)
          .maybeSingle()
      : { data: null };
    const check = defaultCheck && defaultCheck.from_email === fallback?.fromEmail ? defaultCheck : null;
    const own = data
      ? {
          provider: data.provider,
          providerLabel: PROVIDER_LABELS[data.provider as 'ms365' | 'resend'] ?? data.provider,
          fromEmail: data.from_email,
          fromName: data.from_name,
          replyTo: data.reply_to,
          enabled: data.enabled,
          lastCheckAt: data.last_check_at,
          lastCheckStatus: data.last_check_status,
          lastCheckError: data.last_check_error,
          updatedAt: data.updated_at,
          credentials: credentialHints(data.provider, readSecrets(data.credentials_encrypted)),
        }
      : null;

    return NextResponse.json({
      own,
      fallback: fallback
        ? {
            ...describeDefaultSender(fallback),
            lastCheckAt: check?.last_check_at ?? null,
            lastCheckStatus: check?.last_check_status ?? null,
            lastCheckError: check?.last_check_error ?? null,
          }
        : null,
      active: own?.enabled ? 'own' : fallback ? 'fallback' : null,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function PUT(request: Request) {
  try {
    const ctx = await requireRole('admin');
    const limit = checkRateLimit(`admin:emailProvider:${ctx.userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const parsed = parseProviderInput(await request.json().catch(() => null));
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const input = parsed.value;

    const { data: existing } = await ctx.supabase
      .from('email_provider_configs')
      .select('provider, credentials_encrypted, from_email')
      .eq('account_id', ctx.accountId)
      .maybeSingle();

    const savedSecrets = existing ? readSecrets(existing.credentials_encrypted) : {};
    const merged = mergeCredentials(
      input.provider,
      input.credentials,
      existing ? { provider: existing.provider, credentials: savedSecrets } : null,
    );
    if (!merged.ok) return NextResponse.json({ error: merged.error }, { status: 400 });

    // Anything that changes where mail comes from invalidates the last
    // check; a name or reply-to edit does not.
    const changedSender =
      !existing ||
      existing.provider !== input.provider ||
      existing.from_email !== input.fromEmail ||
      // The form sends the IDs back unchanged; only a real change counts.
      Object.entries(input.credentials).some(([k, val]) => savedSecrets[k] !== val);

    const row: Record<string, unknown> = {
      account_id: ctx.accountId,
      provider: input.provider,
      from_email: input.fromEmail,
      from_name: input.fromName,
      reply_to: input.replyTo,
      enabled: input.enabled,
      credentials_encrypted: encrypt(JSON.stringify(merged.credentials)),
      updated_by: ctx.userId,
    };
    if (changedSender) {
      row.last_check_at = null;
      row.last_check_status = null;
      row.last_check_error = null;
    }

    const { error } = await ctx.supabase
      .from('email_provider_configs')
      .upsert(row, { onConflict: 'account_id' });
    if (error) {
      console.error('[PUT /api/settings/email-provider]', error.message);
      return NextResponse.json({ error: 'Could not save email settings.' }, { status: 500 });
    }
    return NextResponse.json({ ok: true, needsTest: changedSender });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE() {
  try {
    const ctx = await requireRole('admin');
    const { error } = await ctx.supabase
      .from('email_provider_configs')
      .delete()
      .eq('account_id', ctx.accountId);
    if (error) {
      console.error('[DELETE /api/settings/email-provider]', error.message);
      return NextResponse.json({ error: 'Could not remove email settings.' }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
