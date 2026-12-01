import type { SupabaseClient } from '@supabase/supabase-js'
import { isFormToken } from './forms'

/**
 * Store a customer's form answers on the send they belong to. Matched by
 * the token we put on the send, inside the same account and contact, so
 * a forged token from another customer cannot overwrite someone else's
 * answers. Returns true when a send was found. A second submission of
 * the same form replaces the answers (WhatsApp lets people resend).
 */
export async function recordFormReply(
  db: SupabaseClient,
  args: {
    accountId: string
    contactId: string
    token: string | null
    answers: Record<string, unknown>
  },
): Promise<boolean> {
  if (!isFormToken(args.token)) return false
  const { data, error } = await db
    .from('whatsapp_form_sends')
    .update({ status: 'answered', answers: args.answers, answered_at: new Date().toISOString() })
    .eq('flow_token', args.token)
    .eq('account_id', args.accountId)
    .eq('contact_id', args.contactId)
    .select('id')
  if (error) {
    console.error('[forms] storing answers failed:', error.message)
    return false
  }
  return Array.isArray(data) && data.length > 0
}
