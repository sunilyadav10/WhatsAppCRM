// ============================================================
// Send the away message to a customer who writes outside business
// hours (migration 067). At most once per conversation within
// AWAY_COOLDOWN_HOURS, claimed atomically so two quick messages can't
// both trigger it.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { AWAY_COOLDOWN_HOURS, awayMessageFor, type AwaySettingsRow } from '@/lib/business-hours';

export interface AwayMessageArgs {
  db: SupabaseClient;
  accountId: string;
  conversationId: string;
  reply: (text: string) => Promise<unknown>;
  now?: Date;
}

/** Returns true when the away message was sent. Never throws. */
export async function maybeSendAwayMessage(args: AwayMessageArgs): Promise<boolean> {
  const now = args.now ?? new Date();
  try {
    const { data: account } = await args.db
      .from('accounts')
      .select('business_hours, away_message_enabled, away_message')
      .eq('id', args.accountId)
      .maybeSingle();
    const text = awayMessageFor(account as AwaySettingsRow | null, now);
    if (!text) return false;

    const cutoff = new Date(now.getTime() - AWAY_COOLDOWN_HOURS * 3_600_000).toISOString();
    const { data: claimed, error } = await args.db
      .from('conversations')
      .update({ away_message_sent_at: now.toISOString() })
      .eq('id', args.conversationId)
      .eq('account_id', args.accountId)
      .or(`away_message_sent_at.is.null,away_message_sent_at.lt.${cutoff}`)
      .select('id');
    if (error || !claimed || claimed.length === 0) return false;

    await args.reply(text);
    return true;
  } catch (err) {
    console.error('[away-message] failed:', err);
    return false;
  }
}
