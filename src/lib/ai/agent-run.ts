import { notifyHandoff } from './handoff-alert'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  dispatchConversationAssigned,
  resolveRoundRobinAssignee,
  runAutomationsForTrigger,
  teamMemberIds,
} from '@/lib/automations/engine'
import { addContactTagIfAbsent } from '@/lib/contacts/tag-write'
import {
  agentActionsPrompt,
  contactFactsBlock,
  type AgentAction,
  type ContactFacts,
  type ResolvedAgentActions,
} from './agent-actions'

interface Named {
  id: string
  name: string
}

export interface AgentContext {
  tags: Named[]
  teams: Named[]
  /** Prompt section for the enabled actions, or null. */
  prompt: string | null
}

function named(rows: unknown): Named[] {
  if (!Array.isArray(rows)) return []
  return rows.filter(
    (r): r is Named => typeof r?.id === 'string' && typeof r?.name === 'string' && r.name.trim() !== '',
  )
}

/**
 * Load what the enabled actions need: the account's tag and team names
 * and, when allowed, the customer's record. Best effort: a failed read
 * just leaves that part out.
 */
export async function loadAgentContext(
  db: SupabaseClient,
  args: { accountId: string; contactId: string; allowed: AgentAction[] },
): Promise<AgentContext> {
  const on = new Set(args.allowed)
  if (on.size === 0) return { tags: [], teams: [], prompt: null }

  const [tagsRes, teamsRes, contact] = await Promise.all([
    on.has('add_tag')
      ? db.from('tags').select('id, name').eq('account_id', args.accountId).order('name').limit(50)
      : Promise.resolve({ data: [] }),
    on.has('route_team')
      ? db.from('teams').select('id, name').eq('account_id', args.accountId).order('name').limit(20)
      : Promise.resolve({ data: [] }),
    on.has('contact_details') ? loadContactFacts(db, args.accountId, args.contactId) : Promise.resolve(null),
  ])
  const tags = named(tagsRes.data)
  const teams = named(teamsRes.data)

  return {
    tags,
    teams,
    prompt: agentActionsPrompt({
      allowed: args.allowed,
      tags: tags.map((t) => t.name),
      teams: teams.map((t) => t.name),
      contact: contact ? contactFactsBlock(contact) : null,
    }),
  }
}

async function loadContactFacts(
  db: SupabaseClient,
  accountId: string,
  contactId: string,
): Promise<ContactFacts | null> {
  try {
    const [{ data: contact }, { data: fields }, { data: deals }] = await Promise.all([
      db
        .from('contacts')
        .select('name, email, company, country, contact_tags(tags(name)), contact_custom_values(custom_field_id, value)')
        .eq('id', contactId)
        .eq('account_id', accountId)
        .maybeSingle(),
      db.from('custom_fields').select('id, field_name').eq('account_id', accountId),
      db
        .from('deals')
        .select('title, status, pipeline_stages(name)')
        .eq('account_id', accountId)
        .eq('contact_id', contactId)
        .eq('status', 'active')
        .order('updated_at', { ascending: false })
        .limit(5),
    ])
    if (!contact) return null
    const c = contact as {
      name?: string | null
      email?: string | null
      company?: string | null
      country?: string | null
      contact_tags?: { tags?: { name?: string } | { name?: string }[] | null }[] | null
      contact_custom_values?: { custom_field_id: string; value: string | null }[] | null
    }
    const fieldName = new Map(
      ((fields ?? []) as { id: string; field_name: string }[]).map((f) => [f.id, f.field_name]),
    )
    const tagNames = (c.contact_tags ?? [])
      .flatMap((ct) => (Array.isArray(ct.tags) ? ct.tags : ct.tags ? [ct.tags] : []))
      .map((t) => t?.name)
      .filter((n): n is string => typeof n === 'string' && n !== '')
    return {
      name: c.name,
      email: c.email,
      company: c.company,
      country: c.country,
      tags: tagNames,
      fields: (c.contact_custom_values ?? [])
        .filter((v) => v.value && fieldName.has(v.custom_field_id))
        .map((v) => ({ name: fieldName.get(v.custom_field_id)!, value: v.value! })),
      deals: ((deals ?? []) as {
        title: string
        status?: string | null
        pipeline_stages?: { name?: string } | { name?: string }[] | null
      }[]).map((d) => {
        const stage = Array.isArray(d.pipeline_stages) ? d.pipeline_stages[0] : d.pipeline_stages
        return { title: d.title, status: d.status, stage: stage?.name ?? null }
      }),
    }
  } catch (err) {
    console.warn('[ai agent] contact details unavailable (continuing):', err)
    return null
  }
}

async function logAction(
  db: SupabaseClient,
  args: { accountId: string; conversationId: string; action: string; label: string; details: Record<string, unknown> },
): Promise<void> {
  const { error } = await db.rpc('record_activity', {
    p_account: args.accountId,
    p_action: args.action,
    p_entity_type: 'conversation',
    p_entity_id: args.conversationId,
    p_label: args.label,
    p_details: args.details,
  })
  if (error) console.warn('[ai agent] activity log failed:', error.message)
}

/**
 * Carry out the resolved actions after the reply went out. Each action
 * is independent: one failing does not stop the others. Returns the
 * actions that were done, for logging and tests.
 */
export async function applyAgentActions(
  db: SupabaseClient,
  args: {
    accountId: string
    conversationId: string
    contactId: string
    actions: ResolvedAgentActions
    /** Note left for whoever picks the chat up after routing. */
    handoffSummary: string
  },
): Promise<string[]> {
  const { accountId, conversationId, contactId, actions } = args
  const done: string[] = []
  let label = ''
  try {
    const { data } = await db.from('contacts').select('name, phone').eq('id', contactId).maybeSingle()
    label = (data?.name as string | undefined) || (data?.phone as string | undefined) || ''
  } catch {
    // label is cosmetic
  }

  for (const tag of actions.tags) {
    try {
      const added = await addContactTagIfAbsent(db, { accountId, contactId, tagId: tag.id })
      if (!added) continue
      done.push(`tag:${tag.name}`)
      await logAction(db, { accountId, conversationId, action: 'ai.tagged', label, details: { to: tag.name } })
      await runAutomationsForTrigger({
        accountId,
        triggerType: 'tag_added',
        contactId,
        context: { tag_id: tag.id, vars: { _tag_chain_depth: 1 } },
      })
    } catch (err) {
      console.warn('[ai agent] tag failed:', err)
    }
  }

  if (actions.team) {
    try {
      const teamId = actions.team.id
      await db
        .from('conversations')
        .update({ team_id: teamId, ai_autoreply_disabled: true, ai_handoff_summary: args.handoffSummary })
        .eq('id', conversationId)
        .eq('account_id', accountId)
      done.push(`team:${actions.team.name}`)
      await logAction(db, { accountId, conversationId, action: 'ai.routed', label, details: { to: teamId } })
      const pool = await teamMemberIds(db, accountId, teamId)
      const agentId = pool.length > 0 ? await resolveRoundRobinAssignee(db, accountId, { pool }) : null
      if (agentId) {
        const { data: assigned } = await db
          .from('conversations')
          .update({ assigned_agent_id: agentId })
          .eq('id', conversationId)
          .is('assigned_agent_id', null)
          .select('id')
        if (assigned && assigned.length > 0) {
          await dispatchConversationAssigned({ accountId, conversationId, agentId })
        }
      }
      await notifyHandoff(db, conversationId, args.handoffSummary)
    } catch (err) {
      console.warn('[ai agent] team routing failed:', err)
    }
  } else if (actions.close) {
    try {
      const { error } = await db
        .from('conversations')
        .update({ status: 'closed', updated_at: new Date().toISOString() })
        .eq('id', conversationId)
        .eq('account_id', accountId)
      if (!error) {
        done.push('close')
        await logAction(db, { accountId, conversationId, action: 'ai.closed', label, details: {} })
      }
    } catch (err) {
      console.warn('[ai agent] close failed:', err)
    }
  }

  return done
}
