// ============================================================
// Apply a consent change and, for keyword replies, confirm it to the
// customer.
//
// Opting out only stops marketing (broadcasts). The conversation stays
// open and agents can still reply: WhatsApp's own rules allow service
// replies, and a guest who texts STOP may still need their booking
// answered.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { getT } from '@/lib/i18n/translate';
import {
  matchConsentKeyword,
  settingsFromRow,
  type AccountConsentRow,
  type ConsentAction,
} from './keywords';

export type ConsentSource = 'keyword' | 'agent' | 'api' | 'import';

const t = getT('Api');

/**
 * Record a consent change. Returns true when the contact's state
 * actually changed (so callers only confirm real changes).
 */
export async function setContactConsent(
  db: SupabaseClient,
  accountId: string,
  contactId: string,
  action: ConsentAction,
  source: ConsentSource,
  now: Date = new Date(),
): Promise<boolean> {
  const at = now.toISOString();
  let q = db
    .from('contacts')
    .update({
      opted_out_at: action === 'opt_out' ? at : null,
      consent_source: source,
      consent_updated_at: at,
    })
    .eq('id', contactId)
    .eq('account_id', accountId);
  // Only flip a contact that is in the other state, so a repeated STOP
  // keeps the original opt-out time and doesn't send a second reply.
  q = action === 'opt_out' ? q.is('opted_out_at', null) : q.not('opted_out_at', 'is', null);
  const { data, error } = await q.select('id');
  if (error) {
    console.error('[consent] update failed:', error.message);
    return false;
  }
  return Array.isArray(data) && data.length > 0;
}

export interface InboundConsentArgs {
  db: SupabaseClient;
  accountId: string;
  contactId: string;
  text: string | null | undefined;
  /** Sends the confirmation text into the conversation. */
  reply: (text: string) => Promise<unknown>;
}

/**
 * Check an inbound message for an opt-out / opt-in keyword and act on
 * it. Returns the action taken (the caller then skips flows,
 * automations and the AI bot for this message), or null.
 */
export async function handleInboundConsent(args: InboundConsentArgs): Promise<ConsentAction | null> {
  if (!args.text) return null;
  const { data: account } = await args.db
    .from('accounts')
    .select('consent_keywords_enabled, opt_out_keywords, opt_in_keywords, opt_out_reply, opt_in_reply')
    .eq('id', args.accountId)
    .maybeSingle();
  const row = (account ?? null) as AccountConsentRow | null;
  const action = matchConsentKeyword(args.text, settingsFromRow(row));
  if (!action) return null;

  const changed = await setContactConsent(args.db, args.accountId, args.contactId, action, 'keyword');
  if (changed) {
    const custom = action === 'opt_out' ? row?.opt_out_reply : row?.opt_in_reply;
    const text = custom?.trim() || t(action === 'opt_out' ? 'consent.optOutReply' : 'consent.optInReply');
    try {
      await args.reply(text);
    } catch (err) {
      console.error('[consent] confirmation reply failed:', err);
    }
  }
  return action;
}
