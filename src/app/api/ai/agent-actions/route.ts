import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { cleanAgentActions } from '@/lib/ai/agent-actions'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/** GET /api/ai/agent-actions: what the AI assistant may do (any member). */
export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    const { data, error } = await supabase
      .from('ai_configs')
      .select('agent_actions')
      .eq('account_id', accountId)
      .maybeSingle()
    if (error) {
      console.error('[ai/agent-actions GET]', error.message)
      return NextResponse.json({ error: t('ai.loadConfigFailed') }, { status: 500 })
    }
    return NextResponse.json({ configured: !!data, actions: cleanAgentActions(data?.agent_actions) })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** PUT /api/ai/agent-actions (admin+): { actions: string[] } */
export async function PUT(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`ai-config:${userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)

    const body = (await request.json().catch(() => null)) as { actions?: unknown } | null
    if (!body || !Array.isArray(body.actions)) {
      return NextResponse.json({ error: t('common.invalidRequestBody') }, { status: 400 })
    }
    const actions = cleanAgentActions(body.actions)
    const { data, error } = await supabase
      .from('ai_configs')
      .update({ agent_actions: actions })
      .eq('account_id', accountId)
      .select('account_id')
    if (error) {
      console.error('[ai/agent-actions PUT]', error.message)
      return NextResponse.json({ error: t('ai.saveConfigFailed') }, { status: 500 })
    }
    if (!data || data.length === 0) {
      return NextResponse.json({ error: t('ai.agentActionsNeedSetup') }, { status: 409 })
    }
    return NextResponse.json({ success: true, actions })
  } catch (err) {
    return toErrorResponse(err)
  }
}
