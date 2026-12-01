import type { SupabaseClient } from '@supabase/supabase-js';

import { fetchAllInChunks, fetchAllPages } from '@/lib/supabase/paged-query';
import { CHAT_MEDIA_BUCKET_ID, chatMediaPath } from '@/lib/storage/chat-media-url';

/**
 * Data requests from a customer: "send me what you hold about me" and
 * "delete my data". Both work on one contact and everything tied to it.
 * The caller checks the role; these run with the service-role client
 * and always filter by account.
 */

export class PersonalDataError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

interface ContactRow {
  id: string;
  account_id: string;
  name: string | null;
  phone: string | null;
  [key: string]: unknown;
}

async function loadContact(db: SupabaseClient, accountId: string, contactId: string): Promise<ContactRow> {
  const { data, error } = await db
    .from('contacts')
    .select('*')
    .eq('id', contactId)
    .eq('account_id', accountId)
    .maybeSingle();
  if (error) throw new PersonalDataError(500, error.message);
  if (!data) throw new PersonalDataError(404, 'Contact not found');
  return data as ContactRow;
}

async function conversationIds(db: SupabaseClient, accountId: string, contactId: string): Promise<string[]> {
  const rows = await fetchAllPages<{ id: string }>((from, to) =>
    db
      .from('conversations')
      .select('id')
      .eq('contact_id', contactId)
      .eq('account_id', accountId)
      .order('id')
      .range(from, to),
  );
  return rows.map((r) => r.id);
}

/** Everything held about one contact, as a plain object for a JSON file. */
export async function collectContactData(
  db: SupabaseClient,
  accountId: string,
  contactId: string,
  now: Date = new Date(),
) {
  const contact = await loadContact(db, accountId, contactId);
  const convIds = await conversationIds(db, accountId, contactId);

  const [tags, customValues, contactNotes, deals, broadcasts, forms] = await Promise.all([
    db.from('contact_tags').select('tags(name)').eq('contact_id', contactId),
    db.from('contact_custom_values').select('value, custom_fields(field_name)').eq('contact_id', contactId),
    db.from('contact_notes').select('note_text, created_at').eq('contact_id', contactId).order('created_at'),
    db
      .from('deals')
      .select('title, value, currency, status, notes, expected_close_date, created_at, closed_at')
      .eq('contact_id', contactId)
      .eq('account_id', accountId),
    db
      .from('broadcast_recipients')
      .select('status, sent_at, delivered_at, read_at, replied_at, button_text, broadcasts(name, template_name)')
      .eq('contact_id', contactId),
    db
      .from('whatsapp_form_sends')
      .select('flow_name, status, answers, created_at, answered_at')
      .eq('contact_id', contactId)
      .eq('account_id', accountId),
  ]);

  const messages = convIds.length
    ? await fetchAllInChunks<Record<string, unknown>, string>(convIds, (slice, from, to) =>
        db
          .from('messages')
          .select('conversation_id, sender_type, content_type, content_text, media_url, template_name, status, created_at')
          .in('conversation_id', slice)
          .order('created_at')
          .order('id')
          .range(from, to),
      )
    : [];

  const { data: convRows } = convIds.length
    ? await db.from('conversations').select('id, status, created_at, closed_at').in('id', convIds)
    : { data: [] as Record<string, unknown>[] };

  const strip = (row: Record<string, unknown>) => {
    // Internal keys that mean nothing to the customer.
    const { account_id: _a, user_id: _u, wa_parent_user_id: _p, ...rest } = row;
    void _a;
    void _u;
    void _p;
    return rest;
  };

  return {
    exported_at: now.toISOString(),
    contact: strip(contact),
    tags: ((tags.data ?? []) as unknown as { tags: { name: string } | null }[])
      .map((r) => r.tags?.name)
      .filter(Boolean),
    custom_fields: ((customValues.data ?? []) as unknown as {
      value: string | null;
      custom_fields: { field_name: string } | null;
    }[]).map((r) => ({ field: r.custom_fields?.field_name ?? null, value: r.value })),
    notes: contactNotes.data ?? [],
    deals: deals.data ?? [],
    broadcasts: (broadcasts.data ?? []) as unknown[],
    forms: (forms?.data ?? []) as unknown[],
    conversations: ((convRows ?? []) as { id: string }[]).map((conv) => ({
      ...conv,
      messages: messages
        .filter((m) => m.conversation_id === conv.id)
        .map(({ conversation_id: _c, ...m }) => {
          void _c;
          return m;
        }),
    })),
  };
}

/** "+91 91510 50709" becomes "+91…0709"; used in the log after erasure. */
export function maskPhone(phone: string | null | undefined): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length < 6) return '…';
  return `+${digits.slice(0, 2)}…${digits.slice(-4)}`;
}

export interface EraseResult {
  messages: number;
  files: number;
  conversations: number;
}

/**
 * Erase one contact and what is tied to them: chats, messages, files,
 * notes, tags, custom values, flow runs, pending automation steps and
 * notifications. Business records that the account needs (deals,
 * broadcast totals, automation run counts) stay, with the person
 * removed from them. Log entries about them keep only a masked number.
 */
export async function eraseContactData(
  db: SupabaseClient,
  accountId: string,
  contactId: string,
  actorId: string,
): Promise<EraseResult> {
  const contact = await loadContact(db, accountId, contactId);
  const convIds = await conversationIds(db, accountId, contactId);
  const masked = maskPhone(contact.phone);

  // Files in private chat storage.
  const media = convIds.length
    ? await fetchAllInChunks<{ media_url: string | null }, string>(convIds, (slice, from, to) =>
        db
          .from('messages')
          .select('media_url')
          .in('conversation_id', slice)
          .not('media_url', 'is', null)
          .order('id')
          .range(from, to),
      )
    : [];
  const paths = [...new Set(media.map((m) => chatMediaPath(m.media_url)).filter((p): p is string => !!p))]
    // Never touch another account's folder, whatever a URL says.
    .filter((p) => p.startsWith(`account-${accountId}/`));
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await db.storage.from(CHAT_MEDIA_BUCKET_ID).remove(paths.slice(i, i + 100));
    if (error) throw new PersonalDataError(500, `Could not remove files: ${error.message}`);
  }

  const { count: messageCount } = convIds.length
    ? await db.from('messages').select('id', { count: 'exact', head: true }).in('conversation_id', convIds)
    : { count: 0 };

  const steps: PromiseLike<{ error: { message: string } | null }>[] = [];
  if (convIds.length) {
    // deals.conversation_id has no cascade; keep the deal, drop the link.
    steps.push(db.from('deals').update({ conversation_id: null }).in('conversation_id', convIds));
  }
  steps.push(db.from('flow_runs').delete().eq('contact_id', contactId));
  steps.push(db.from('automation_pending_executions').delete().eq('contact_id', contactId));
  steps.push(db.from('notifications').delete().eq('contact_id', contactId));
  steps.push(db.from('broadcast_recipients').update({ template_params: null }).eq('contact_id', contactId));
  for (const result of await Promise.all(steps)) {
    if (result.error) throw new PersonalDataError(500, result.error.message);
  }

  const { error: delError } = await db.from('contacts').delete().eq('id', contactId).eq('account_id', accountId);
  if (delError) throw new PersonalDataError(500, delError.message);

  // Earlier log rows carry the name or number; keep only the mask.
  await db
    .from('activity_log')
    .update({ entity_label: masked, details: {} })
    .eq('account_id', accountId)
    .in('entity_id', [contactId, ...convIds]);

  const result: EraseResult = {
    messages: messageCount ?? 0,
    files: paths.length,
    conversations: convIds.length,
  };
  await db.from('activity_log').insert({
    account_id: accountId,
    actor_id: actorId,
    action: 'contact.erased',
    entity_type: 'contact',
    entity_id: contactId,
    entity_label: masked,
    details: result,
  });
  return result;
}

/** Log an export so admins can see who downloaded someone's data. */
export async function logContactExport(
  db: SupabaseClient,
  accountId: string,
  contactId: string,
  actorId: string,
  label: string,
): Promise<void> {
  await db.from('activity_log').insert({
    account_id: accountId,
    actor_id: actorId,
    action: 'contact.exported',
    entity_type: 'contact',
    entity_id: contactId,
    entity_label: label.slice(0, 200),
  });
}
