import type { SupabaseClient } from '@supabase/supabase-js'

import {
  dispatchConversationAssigned,
  resolveRoundRobinAssignee,
  teamMemberIds,
} from '@/lib/automations/engine'

export interface AutoAssignSettings {
  enabled: boolean
  pool: string[] | null
  onlineOnly: boolean
}

export type AutoAssignOutcome =
  | { assigned: true; agentId: string }
  | {
      assigned: false
      reason: 'off' | 'ai_handles' | 'already_assigned' | 'closed' | 'nobody_available' | 'error'
    }

/**
 * When a customer writes in an open chat that nobody owns, give it to a
 * teammate: online first, then whoever has the fewest open chats. Off
 * unless the account switched it on in Settings > Inbox.
 *
 * Stands down when AI auto-reply is on for the account, because an
 * assigned chat mutes the AI; the AI's own hand-off assigns instead.
 * The write only lands while the chat is still unassigned, so two
 * messages arriving together can't assign it twice. Never throws.
 */
export async function maybeAutoAssign(input: {
  db: SupabaseClient
  accountId: string
  conversationId: string
}): Promise<AutoAssignOutcome> {
  const { db, accountId, conversationId } = input
  try {
    const { data: account } = await db
      .from('accounts')
      .select('auto_assign_enabled, auto_assign_pool, auto_assign_online_only')
      .eq('id', accountId)
      .maybeSingle()
    const settings = account as {
      auto_assign_enabled?: boolean
      auto_assign_pool?: string[] | null
      auto_assign_online_only?: boolean
    } | null
    if (!settings?.auto_assign_enabled) return { assigned: false, reason: 'off' }

    const { data: ai } = await db
      .from('ai_configs')
      .select('auto_reply_enabled, is_active')
      .eq('account_id', accountId)
      .maybeSingle()
    const aiRow = ai as { auto_reply_enabled?: boolean; is_active?: boolean } | null
    if (aiRow?.auto_reply_enabled && aiRow?.is_active) return { assigned: false, reason: 'ai_handles' }

    const { data: conv } = await db
      .from('conversations')
      .select('status, assigned_agent_id, team_id')
      .eq('id', conversationId)
      .eq('account_id', accountId)
      .maybeSingle()
    const c = conv as { status?: string; assigned_agent_id?: string | null; team_id?: string | null } | null
    if (!c) return { assigned: false, reason: 'error' }
    if (c.assigned_agent_id) return { assigned: false, reason: 'already_assigned' }
    if (c.status === 'closed') return { assigned: false, reason: 'closed' }

    // A chat in a team queue goes to a member of that team. A team with
    // nobody in it falls back to the account's usual pool.
    const teamPool = c.team_id ? await teamMemberIds(db, accountId, c.team_id) : []
    const agentId = await resolveRoundRobinAssignee(db, accountId, {
      pool: teamPool.length > 0 ? teamPool : (settings.auto_assign_pool ?? null),
      onlineOnly: Boolean(settings.auto_assign_online_only),
    })
    if (!agentId) return { assigned: false, reason: 'nobody_available' }

    const { data: claimed } = await db
      .from('conversations')
      .update({ assigned_agent_id: agentId })
      .eq('id', conversationId)
      .eq('account_id', accountId)
      .is('assigned_agent_id', null)
      .select('id')
    if (!Array.isArray(claimed) || claimed.length === 0) {
      return { assigned: false, reason: 'already_assigned' }
    }

    await dispatchConversationAssigned({ accountId, conversationId, agentId })
    return { assigned: true, agentId }
  } catch (err) {
    console.error('[auto-assign] failed:', err)
    return { assigned: false, reason: 'error' }
  }
}

