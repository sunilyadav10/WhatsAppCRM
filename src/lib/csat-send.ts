import type { SupabaseClient } from '@supabase/supabase-js';

import { engineSendInteractive } from '@/lib/automations/meta-send';
import { resolveAuditUserId } from '@/lib/api/v1/contacts';
import { DEFAULT_CSAT_THANKS, csatSurveyPayload, type CsatScore } from '@/lib/csat';

/**
 * Server side of satisfaction surveys: send them on schedule and record
 * the answer from the webhook. Both run with the service-role client.
 */

interface DueRow {
  conversation_id: string;
  account_id: string;
  contact_id: string;
  closed_at: string;
  agent_id: string | null;
  team_id: string | null;
}

export async function sendDueCsatSurveys(db: SupabaseClient): Promise<{ sent: number; failed: number; error?: string }> {
  const { data, error } = await db.rpc('due_csat_conversations', { p_limit: 50 });
  if (error) {
    console.error('[csat] due lookup failed:', error.message);
    return { sent: 0, failed: 0, error: error.message };
  }
  const rows = (data ?? []) as DueRow[];
  const accounts = new Map<string, { question: string | null; senderId: string }>();
  let sent = 0;
  let failed = 0;

  for (const row of rows) {
    // The unique (conversation_id, closed_at) row is the claim: a second
    // scheduler pass can never ask the same closed chat twice.
    const { data: survey, error: claimError } = await db
      .from('csat_surveys')
      .insert({
        account_id: row.account_id,
        conversation_id: row.conversation_id,
        contact_id: row.contact_id,
        agent_id: row.agent_id,
        team_id: row.team_id,
        closed_at: row.closed_at,
        status: 'sending',
      })
      .select('id')
      .single();
    if (claimError || !survey) continue;

    try {
      let account = accounts.get(row.account_id);
      if (!account) {
        const { data: acc } = await db.from('accounts').select('csat_question').eq('id', row.account_id).maybeSingle();
        account = {
          question: (acc?.csat_question as string | null) ?? null,
          senderId: await resolveAuditUserId(db, row.account_id),
        };
        accounts.set(row.account_id, account);
      }
      await engineSendInteractive({
        accountId: row.account_id,
        userId: account.senderId,
        conversationId: row.conversation_id,
        contactId: row.contact_id,
        payload: csatSurveyPayload(survey.id as string, account.question),
      });
      await db
        .from('csat_surveys')
        .update({ status: 'sent', sent_at: new Date().toISOString() })
        .eq('id', survey.id);
      sent++;
    } catch (err) {
      failed++;
      await db
        .from('csat_surveys')
        .update({ status: 'failed', error: (err instanceof Error ? err.message : String(err)).slice(0, 500) })
        .eq('id', survey.id);
    }
  }
  return { sent, failed };
}

/**
 * Record a tapped answer. Only the survey sent in this chat counts, and
 * only once; returns false for anything else so the message is handled
 * as a normal reply.
 */
export async function recordCsatAnswer(args: {
  db: SupabaseClient;
  accountId: string;
  conversationId: string;
  surveyId: string;
  score: CsatScore;
  reply: (text: string) => Promise<unknown>;
}): Promise<boolean> {
  const { db, accountId, conversationId, surveyId, score } = args;
  const { data, error } = await db
    .from('csat_surveys')
    .update({ status: 'answered', score, responded_at: new Date().toISOString() })
    .eq('id', surveyId)
    .eq('account_id', accountId)
    .eq('conversation_id', conversationId)
    .in('status', ['sent', 'sending'])
    .select('id')
    .maybeSingle();
  if (error) {
    console.error('[csat] recording answer failed:', error.message);
    return false;
  }
  if (!data) {
    // Already answered (a second tap) still belongs to the survey: no
    // thank-you again, but don't treat it as a new customer question.
    const { data: existing } = await db
      .from('csat_surveys')
      .select('id')
      .eq('id', surveyId)
      .eq('account_id', accountId)
      .eq('conversation_id', conversationId)
      .maybeSingle();
    return !!existing;
  }
  const { data: acc } = await db.from('accounts').select('csat_thanks').eq('id', accountId).maybeSingle();
  try {
    await args.reply(((acc?.csat_thanks as string | null) || DEFAULT_CSAT_THANKS).slice(0, 1000));
  } catch (err) {
    console.error('[csat] thank-you message failed:', err);
  }
  return true;
}

