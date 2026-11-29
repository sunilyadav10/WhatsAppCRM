import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { loadAiConfig } from '@/lib/ai/config'
import { generateReply } from '@/lib/ai/generate'
import { logAiUsage } from '@/lib/ai/usage'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { AiError } from '@/lib/ai/types'
import {
  BUILD_MAX_DESCRIPTION,
  buildAutomationPrompt,
  buildFlowPrompt,
  extractJson,
  sanitizeAutomationDraft,
  sanitizeFlowDraft,
  type BuildResources,
} from '@/lib/ai/build-draft'
import { validateStepsForActivation, validateTriggerForActivation } from '@/lib/automations/validate'
import { validateFlowForActivation } from '@/lib/flows/validate'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/** Structured drafts are longer than a chat reply. */
const BUILD_MAX_OUTPUT_TOKENS = 4096
const BUILD_TIMEOUT_MS = 60_000

/**
 * POST /api/ai/build  (agent+, same as creating an automation or flow)
 *
 * Body: { kind: 'automation' | 'flow', description: string }
 *
 * Automation → { draft, issues }: nothing is stored; the client opens
 *   the draft unsaved in the editor.
 * Flow → { flow, issues }: stored as an inactive draft (flows are edited
 *   in place), so it can be opened in the flow editor.
 *
 * `issues` are the usual activation checks (for example a tag the person
 * still has to pick); they never block the draft.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')

    const userLimit = checkRateLimit(`ai-draft:${userId}`, RATE_LIMITS.aiDraft)
    if (!userLimit.success) return rateLimitResponse(userLimit)
    const accountLimit = checkRateLimit(`ai-draft-acct:${accountId}`, RATE_LIMITS.aiDraftAccount)
    if (!accountLimit.success) return rateLimitResponse(accountLimit)

    const body = (await request.json().catch(() => null)) as
      | { kind?: unknown; description?: unknown }
      | null
    const kind = body?.kind === 'flow' ? 'flow' : body?.kind === 'automation' ? 'automation' : null
    const description =
      typeof body?.description === 'string' ? body.description.trim().slice(0, BUILD_MAX_DESCRIPTION) : ''
    if (!kind) {
      return NextResponse.json({ error: t('ai.buildKindInvalid'), code: 'bad_kind' }, { status: 400 })
    }
    if (description.length < 10) {
      return NextResponse.json(
        { error: t('ai.buildDescriptionTooShort'), code: 'description_too_short' },
        { status: 400 },
      )
    }

    const config = await loadAiConfig(supabase, accountId).catch((err) => {
      console.error('[ai/build] loadAiConfig error:', err)
      throw new AiError(t('ai.storedKeyUndecryptable'), { code: 'key_decrypt_failed', status: 400 })
    })
    if (!config) {
      return NextResponse.json({ error: t('ai.notConfigured'), code: 'ai_not_configured' }, { status: 400 })
    }

    // RLS scopes this to the caller's account.
    const { data: tagRows } = await supabase.from('tags').select('id, name').order('name').limit(200)
    const resources: BuildResources = {
      tags: ((tagRows ?? []) as { id: string; name: string }[]).filter((r) => r.id && r.name),
    }

    const systemPrompt =
      kind === 'automation' ? buildAutomationPrompt(resources) : buildFlowPrompt(resources)
    const { text, usage } = await generateReply({
      config,
      systemPrompt,
      messages: [{ role: 'user', content: `Description from the business:\n${description}` }],
      maxOutputTokens: BUILD_MAX_OUTPUT_TOKENS,
      timeoutMs: BUILD_TIMEOUT_MS,
    })

    try {
      void logAiUsage(supabaseAdmin(), {
        accountId,
        conversationId: null,
        mode: 'draft',
        provider: config.provider,
        model: config.model,
        usage,
      })
    } catch (logErr) {
      console.error('[ai/build] usage log skipped:', logErr)
    }

    const parsed = extractJson(text)

    if (kind === 'automation') {
      const draft = sanitizeAutomationDraft(parsed, resources)
      if (!draft) return couldNotBuild()
      const issues = [
        ...validateTriggerForActivation(draft.trigger_type, draft.trigger_config),
        ...validateStepsForActivation(draft.steps),
      ]
      return NextResponse.json({ draft, issues })
    }

    const draft = sanitizeFlowDraft(parsed, resources)
    if (!draft) return couldNotBuild()
    const issues = validateFlowForActivation(
      {
        name: draft.name,
        trigger_type: draft.trigger_type,
        trigger_config: draft.trigger_config,
        entry_node_id: draft.entry_node_id,
      },
      draft.nodes,
    )

    const admin = supabaseAdmin()
    const { data: flow, error: flowErr } = await admin
      .from('flows')
      .insert({
        user_id: userId,
        account_id: accountId,
        name: draft.name,
        description: draft.description || null,
        status: 'draft',
        trigger_type: draft.trigger_type,
        trigger_config: draft.trigger_config,
        entry_node_id: draft.entry_node_id,
      })
      .select()
      .single()
    if (flowErr || !flow) {
      console.error('[ai/build] flow insert failed:', flowErr)
      return NextResponse.json({ error: t('common.insertFailed') }, { status: 500 })
    }
    const { error: nodesErr } = await admin.from('flow_nodes').insert(
      draft.nodes.map((n) => ({
        flow_id: flow.id,
        node_key: n.node_key,
        node_type: n.node_type,
        config: n.config,
      })),
    )
    if (nodesErr) {
      // Same rollback as the template clone path: no half-built drafts.
      await admin.from('flows').delete().eq('id', flow.id)
      console.error('[ai/build] flow nodes insert failed:', nodesErr)
      return NextResponse.json({ error: nodesErr.message }, { status: 500 })
    }
    return NextResponse.json({ flow, issues }, { status: 201 })
  } catch (err) {
    if (err instanceof AiError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    }
    return toErrorResponse(err)
  }
}

function couldNotBuild() {
  return NextResponse.json(
    {
      error: t('ai.buildUnparseable'),
      code: 'unparseable',
    },
    { status: 502 },
  )
}
