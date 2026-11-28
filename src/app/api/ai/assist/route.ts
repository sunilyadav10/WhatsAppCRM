import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { loadAiConfig } from '@/lib/ai/config'
import { buildConversationContext } from '@/lib/ai/context'
import { generateReply } from '@/lib/ai/generate'
import { logAiUsage } from '@/lib/ai/usage'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { AiError } from '@/lib/ai/types'
import {
  buildAssistMessages,
  buildAssistSystemPrompt,
  isAssistKind,
  parseGuestBrief,
  parseSuggestions,
} from '@/lib/ai/assist'
import { detectGuestLanguage } from '@/lib/ai/language'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/**
 * POST /api/ai/assist  (agent+)
 *
 * Body: { conversation_id, kind: 'summary' | 'suggestions' }
 * Returns: { brief: GuestBrief } or { suggestions: string[] }
 *
 * Same access, rate limits and BYO provider as /api/ai/draft, and just
 * as read-only: it never sends or stores anything. Only runs when an
 * agent asks for it, so there is no background spend.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')

    // Shares the draft budget: these are the same kind of agent-triggered
    // call on the same key, so one limit keeps total spend predictable.
    const userLimit = checkRateLimit(`ai-draft:${userId}`, RATE_LIMITS.aiDraft)
    if (!userLimit.success) return rateLimitResponse(userLimit)
    const accountLimit = checkRateLimit(`ai-draft-acct:${accountId}`, RATE_LIMITS.aiDraftAccount)
    if (!accountLimit.success) return rateLimitResponse(accountLimit)

    const body = await request.json().catch(() => null)
    const conversationId =
      body && typeof body.conversation_id === 'string' ? body.conversation_id : ''
    if (!conversationId) {
      return NextResponse.json({ error: t('ai.conversationIdRequired') }, { status: 400 })
    }
    const kind = body?.kind
    if (!isAssistKind(kind)) {
      return NextResponse.json({ error: 'Unknown assist kind', code: 'bad_kind' }, { status: 400 })
    }

    // RLS scopes the SSR client to the caller's account.
    const { data: conversation, error: convErr } = await supabase
      .from('conversations')
      .select('id')
      .eq('id', conversationId)
      .maybeSingle()
    if (convErr) {
      console.error('[ai/assist] conversation lookup error:', convErr)
      return NextResponse.json({ error: t('common.failedToLoadConversation') }, { status: 500 })
    }
    if (!conversation) {
      return NextResponse.json({ error: t('common.conversationNotFound') }, { status: 404 })
    }

    const config = await loadAiConfig(supabase, accountId).catch((err) => {
      console.error('[ai/assist] loadAiConfig error:', err)
      throw new AiError(t('ai.storedKeyUndecryptable'), { code: 'key_decrypt_failed', status: 400 })
    })
    if (!config) {
      return NextResponse.json(
        { error: t('ai.notConfigured'), code: 'ai_not_configured' },
        { status: 400 },
      )
    }

    const transcript = await buildConversationContext(supabase, conversationId)
    if (!transcript.some((m) => m.role === 'user')) {
      return NextResponse.json({ error: t('ai.noMessages'), code: 'no_messages' }, { status: 400 })
    }

    const { text, usage } = await generateReply({
      config,
      systemPrompt: buildAssistSystemPrompt(kind, config.systemPrompt, transcript),
      messages: buildAssistMessages(kind, transcript),
    })

    // Logged under the existing 'draft' mode (agent-requested help), so
    // no schema change is needed. Best-effort and not awaited.
    try {
      void logAiUsage(supabaseAdmin(), {
        accountId,
        conversationId,
        mode: 'draft',
        provider: config.provider,
        model: config.model,
        usage,
      })
    } catch (logErr) {
      console.error('[ai/assist] usage log skipped:', logErr)
    }

    if (kind === 'summary') {
      const brief = parseGuestBrief(text, detectGuestLanguage(transcript))
      if (!brief) {
        return NextResponse.json({ error: t('ai.emptyResponse', { provider: config.provider }), code: 'empty' }, { status: 502 })
      }
      return NextResponse.json({ brief })
    }
    return NextResponse.json({ suggestions: parseSuggestions(text) })
  } catch (err) {
    if (err instanceof AiError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    }
    return toErrorResponse(err)
  }
}
