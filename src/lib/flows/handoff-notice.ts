import type { SupabaseClient } from '@supabase/supabase-js'
import { buildConversationContext } from '@/lib/ai/context'
import { buildHandoffSummary } from '@/lib/ai/handoff'
import { holdingLine, notifyHandoff } from '@/lib/ai/handoff-alert'
import { engineSendText } from './meta-send'

/**
 * A flow handed the chat to a person (handoff node, or its fallback ran
 * out). Without this the customer heard nothing after tapping a button,
 * and the AI assistant kept answering as if nobody had been asked. So:
 *   1. tell the customer a colleague will reply (the admin's handoff
 *      message from Settings > AI, else the built-in line in their
 *      language);
 *   2. pause the AI assistant on this chat, with a note saying why, so
 *      the person picking it up sees the reason in the inbox;
 *   3. send the in-app notification (assignee, else team, else admins).
 * Best-effort throughout: a failure here never undoes the handoff.
 */
export async function announceFlowHandoff(
  db: SupabaseClient,
  args: {
    accountId: string
    userId: string
    conversationId: string | null
    contactId: string | null
    note?: string | null
  },
): Promise<void> {
  const { accountId, userId, conversationId, contactId } = args
  if (!conversationId) return
  try {
    const messages = await buildConversationContext(db, conversationId).catch(() => [])

    let custom: string | null = null
    const { data: cfg } = await db
      .from('ai_configs')
      .select('handoff_message')
      .eq('account_id', accountId)
      .maybeSingle()
    custom = (cfg as { handoff_message?: string | null } | null)?.handoff_message ?? null

    if (contactId) {
      try {
        await engineSendText({
          accountId,
          userId,
          conversationId,
          contactId,
          text: holdingLine(messages, custom),
        })
      } catch (err) {
        console.warn('[flows] handoff acknowledgement failed:', err)
      }
    }

    const summary = buildHandoffSummary({
      messages,
      replyCount: 0,
      kind: 'flow',
      reason: args.note ?? null,
    })
    await db
      .from('conversations')
      .update({ ai_autoreply_disabled: true, ai_handoff_summary: summary })
      .eq('id', conversationId)
    await notifyHandoff(db, conversationId, summary)
  } catch (err) {
    console.warn('[flows] handoff notice failed:', err)
  }
}
