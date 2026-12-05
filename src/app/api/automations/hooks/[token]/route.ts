import { NextResponse } from 'next/server';

import { runAfterResponse } from '@/lib/runtime/after-response';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { runWebhookAutomation } from '@/lib/automations/engine';
import {
  MAX_WEBHOOK_BODY_BYTES,
  isWebhookToken,
  webhookContact,
  webhookVars,
} from '@/lib/automations/webhook-trigger';
import { ContactError, findOrCreateContact, resolveAuditUserId } from '@/lib/api/v1/contacts';
import { findOrCreateConversation } from '@/lib/conversations/find-or-create';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';

/**
 * POST /api/automations/hooks/:token
 *
 * Public entry for an automation with the "Incoming webhook" trigger.
 * The token in the path is the secret. Body: JSON with a phone number
 * (with + and country code) and any other fields; replies 202 once the
 * contact is found or created and the run is queued.
 */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!isWebhookToken(token)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const limit = checkRateLimit(`automation-hook:${token}`, { limit: 60, windowMs: 60_000 });
  if (!limit.success) return rateLimitResponse(limit);

  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_WEBHOOK_BODY_BYTES) {
    return NextResponse.json({ error: 'Body too large (64 KB max)' }, { status: 413 });
  }
  const text = await request.text();
  if (text.length > MAX_WEBHOOK_BODY_BYTES) {
    return NextResponse.json({ error: 'Body too large (64 KB max)' }, { status: 413 });
  }
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    return NextResponse.json({ error: 'Body must be JSON' }, { status: 400 });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Body must be a JSON object' }, { status: 400 });
  }

  const db = supabaseAdmin();
  const { data: automation, error } = await db
    .from('automations')
    .select('id, account_id, is_active')
    .eq('trigger_type', 'webhook_received')
    .filter('trigger_config->>token', 'eq', token)
    .maybeSingle();
  if (error) {
    console.error('[automation-hook] lookup failed:', error.message);
    return NextResponse.json({ error: 'Lookup failed' }, { status: 500 });
  }
  if (!automation) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!automation.is_active) {
    return NextResponse.json({ error: 'This automation is switched off' }, { status: 409 });
  }

  const record = body as Record<string, unknown>;
  const contactInput = webhookContact(record);
  if (!contactInput) {
    return NextResponse.json(
      { error: "Send the customer's phone number in 'phone', with + and country code" },
      { status: 400 },
    );
  }

  let contact: { id: string; created: boolean };
  try {
    const auditUserId = await resolveAuditUserId(db, automation.account_id);
    contact = await findOrCreateContact(db, automation.account_id, auditUserId, contactInput);
    // Send steps need a chat; a contact that never wrote in has none yet.
    await findOrCreateConversation(db, automation.account_id, auditUserId, contact.id);
  } catch (err) {
    if (err instanceof ContactError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[automation-hook] contact failed:', err);
    return NextResponse.json({ error: 'Could not save the contact' }, { status: 500 });
  }

  const vars = webhookVars(record);
  await runAfterResponse(async () => {
    await runWebhookAutomation({
      automationId: automation.id,
      accountId: automation.account_id,
      contactId: contact.id,
      vars,
    });
  });

  return NextResponse.json(
    { ok: true, contact_id: contact.id, contact_created: contact.created },
    { status: 202 },
  );
}

export function GET() {
  return NextResponse.json({ error: 'Send a POST request with a JSON body' }, { status: 405 });
}
