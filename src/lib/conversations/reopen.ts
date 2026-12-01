import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Re-open a closed conversation because the customer wrote again
 * (issue #409).
 *
 * Inbound processing bumps `unread_count` but used to leave `status`
 * alone, so a thread an agent closed — or that a `close_conversation`
 * automation step closed — stayed `closed` while accumulating unread
 * customer messages. It read as resolved, and it dropped out of the
 * inbox's Open filter, so an agent working that filter never saw the
 * reply. (Automation dispatch is unaffected either way: it keys on
 * account + trigger + contact, never conversation status.)
 *
 * Lives here rather than inline in the webhook so it can be tested
 * without standing up the whole route, and so any future inbound path
 * gets the same behaviour for free.
 */
export async function reopenClosedConversation(
  db: SupabaseClient,
  conversation: { id: string; status?: string | null },
): Promise<boolean> {
  // Nothing to do for open/pending threads, which is the common case —
  // skipping the round trip keeps inbound processing as cheap as it was.
  if (conversation.status !== 'closed') return false

  const { error } = await db
    .from('conversations')
    // A reopened chat is a new customer session, so the AI gets a fresh
    // reply budget.
    .update({ status: 'open', ai_reply_count: 0, updated_at: new Date().toISOString() })
    .eq('id', conversation.id)
    // Re-checked in SQL, not just in the `if` above: the caller's row was
    // read earlier in the request, so two concurrent inbound deliveries
    // both holding a stale `status: 'closed'` must not be able to write
    // 'open' back over an agent who re-closed the thread in between.
    .eq('status', 'closed')

  if (error) {
    // Best-effort, same as the conversation update this follows: a failed
    // re-open must not abort inbound processing (and make Meta redeliver).
    console.error('Error re-opening conversation:', error)
    return false
  }

  return true
}

/**
 * After a closed chat reopens, lift a pause the AI put on itself (a
 * handoff or the reply cap, which always leave a note) so the assistant
 * can answer the new question. A pause a person set (no note) and a chat
 * a person is assigned to are left alone. Best-effort.
 */
export async function resumeAiAfterReopen(
  db: SupabaseClient,
  conversationId: string,
): Promise<void> {
  const { error } = await db
    .from('conversations')
    .update({ ai_autoreply_disabled: false, ai_handoff_summary: null })
    .eq('id', conversationId)
    .eq('ai_autoreply_disabled', true)
    .not('ai_handoff_summary', 'is', null)
    .is('assigned_agent_id', null)
  if (error) console.error('Error resuming AI after re-open:', error)
}
