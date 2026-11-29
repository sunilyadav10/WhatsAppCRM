// ============================================================
// POST /api/auth/send-email-hook
//
// Supabase Auth's "Send Email" hook target. Verifies the signature,
// renders the branded email and sends it through the deployment's
// email provider. See src/lib/email/auth-hook.ts and
// docs/email-sender.md.
//
// Answers 200 {} on success. On failure, answers with Supabase's hook
// error shape so the person sees "could not send email" instead of a
// silent success.
// ============================================================

import { NextResponse } from 'next/server';

import { planAuthEmails, verifyHookSignature, type HookPayload } from '@/lib/email/auth-hook';
import { resolveEmailProvider } from '@/lib/email/config';
import { sendEmail } from '@/lib/email/send';

export const dynamic = 'force-dynamic';

function hookError(status: number, message: string) {
  return NextResponse.json({ error: { http_code: status, message } }, { status });
}

export async function POST(request: Request) {
  const body = await request.text();
  if (!verifyHookSignature(body, request.headers, process.env.SEND_EMAIL_HOOK_SECRET)) {
    return hookError(401, 'Invalid hook signature');
  }

  let payload: HookPayload;
  try {
    payload = JSON.parse(body) as HookPayload;
  } catch {
    return hookError(400, 'Invalid JSON');
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) return hookError(500, 'Server is missing NEXT_PUBLIC_SUPABASE_URL');

  let planned;
  try {
    planned = planAuthEmails(payload, {
      supabaseUrl,
      appUrl: process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, '') || null,
    });
  } catch (err) {
    return hookError(400, err instanceof Error ? err.message : 'Unsupported payload');
  }

  const provider = await resolveEmailProvider();
  if (!provider) return hookError(500, 'No email provider is set up on the server');

  for (const item of planned) {
    const result = await sendEmail(item.to, item.email, { provider });
    if (result.status !== 'sent') {
      const reason = result.status === 'failed' ? result.error : result.reason;
      return hookError(502, `Email could not be sent: ${reason}`);
    }
  }
  return NextResponse.json({});
}
