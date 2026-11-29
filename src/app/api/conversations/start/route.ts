import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { ContactError, findOrCreateContact } from '@/lib/api/v1/contacts';
import { findOrCreateConversation } from '@/lib/conversations/find-or-create';
import { getT } from '@/lib/i18n/translate';

const t = getT('Api');

const MAX_NAME_LEN = 120;

/**
 * POST /api/conversations/start
 *   { contact_id }            open (or create) the chat with a contact
 *   { phone, name? }          same, creating the contact if it's new
 *
 * Returns { conversation_id, contact_id, created_contact }. The inbox then
 * opens the chat; the composer decides whether a template is needed
 * (outside WhatsApp's 24-hour window).
 */
export async function POST(request: Request) {
  try {
    const ctx = await requireRole('agent');
    const body = (await request.json().catch(() => null)) as {
      contact_id?: unknown;
      phone?: unknown;
      name?: unknown;
    } | null;

    let contactId: string | null = null;
    let createdContact = false;

    if (typeof body?.contact_id === 'string' && body.contact_id) {
      const { data } = await ctx.supabase
        .from('contacts')
        .select('id')
        .eq('id', body.contact_id)
        .eq('account_id', ctx.accountId)
        .maybeSingle();
      if (!data) {
        return NextResponse.json({ error: t('send.contactNotFound') }, { status: 404 });
      }
      contactId = data.id as string;
    } else if (typeof body?.phone === 'string' && body.phone.trim()) {
      const name =
        typeof body.name === 'string' && body.name.trim()
          ? body.name.trim().slice(0, MAX_NAME_LEN)
          : undefined;
      try {
        const res = await findOrCreateContact(ctx.supabase, ctx.accountId, ctx.userId, {
          phone: body.phone.trim(),
          name,
        });
        contactId = res.id;
        createdContact = res.created;
      } catch (err) {
        if (err instanceof ContactError && err.status === 400) {
          return NextResponse.json({ error: t('newChat.invalidPhone') }, { status: 400 });
        }
        throw err;
      }
    } else {
      return NextResponse.json({ error: t('newChat.missingTarget') }, { status: 400 });
    }

    const conversationId = await findOrCreateConversation(
      ctx.supabase,
      ctx.accountId,
      ctx.userId,
      contactId,
    );
    if (!conversationId) {
      return NextResponse.json({ error: t('send.openConversationFailed') }, { status: 500 });
    }

    return NextResponse.json({
      conversation_id: conversationId,
      contact_id: contactId,
      created_contact: createdContact,
    });
  } catch (error) {
    if (error instanceof ContactError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return toErrorResponse(error);
  }
}
