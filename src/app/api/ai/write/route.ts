import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { loadAiConfig } from '@/lib/ai/config'
import { buildConversationContext } from '@/lib/ai/context'
import { generateReply } from '@/lib/ai/generate'
import { logAiUsage } from '@/lib/ai/usage'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { AiError } from '@/lib/ai/types'
import { detectGuestLanguage } from '@/lib/ai/language'
import {
  MAX_BRIEF_CHARS,
  MAX_TRANSLATE_CHARS,
  MIN_BRIEF_CHARS,
  buildTemplateMessages,
  buildTemplateSystemPrompt,
  buildTranslateMessages,
  buildTranslateSystemPrompt,
  cleanLanguageName,
  isWritableCategory,
  isWriteKind,
  parseTemplateDraft,
  parseTranslation,
} from '@/lib/ai/write'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/**
 * POST /api/ai/write  (agent+)
 *
 * Translate:
 *   { kind: 'translate', text, target_language }            → { text }
 *   { kind: 'translate', text, conversation_id }            → { text, language }
 *     (no target: translate into the customer's language, detected
 *     from their recent messages)
 * Template:
 *   { kind: 'template', brief, category, language }          → { body, samples, category }
 *
 * Same access, rate limits and BYO provider as /api/ai/draft, and just
 * as read-only: nothing is sent, saved or submitted to Meta.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')

    const userLimit = checkRateLimit(`ai-draft:${userId}`, RATE_LIMITS.aiDraft)
    if (!userLimit.success) return rateLimitResponse(userLimit)
    const accountLimit = checkRateLimit(`ai-draft-acct:${accountId}`, RATE_LIMITS.aiDraftAccount)
    if (!accountLimit.success) return rateLimitResponse(accountLimit)

    const body = await request.json().catch(() => null)
    const kind = body?.kind
    if (!isWriteKind(kind)) {
      return NextResponse.json({ error: t('ai.writeKindInvalid'), code: 'bad_kind' }, { status: 400 })
    }

    let systemPrompt: string
    let messages: ReturnType<typeof buildTranslateMessages>
    let language: string | null = null
    let conversationId: string | null = null
    let templateCategory: 'Marketing' | 'Utility' = 'Marketing'

    const config = await loadAiConfig(supabase, accountId).catch((err) => {
      console.error('[ai/write] loadAiConfig error:', err)
      throw new AiError(t('ai.storedKeyUndecryptable'), { code: 'key_decrypt_failed', status: 400 })
    })
    if (!config) {
      return NextResponse.json({ error: t('ai.notConfigured'), code: 'ai_not_configured' }, { status: 400 })
    }

    if (kind === 'translate') {
      const text = typeof body.text === 'string' ? body.text.trim() : ''
      if (!text) {
        return NextResponse.json({ error: t('ai.textRequired'), code: 'text_required' }, { status: 400 })
      }
      if (text.length > MAX_TRANSLATE_CHARS) {
        return NextResponse.json(
          { error: t('ai.textTooLong', { max: MAX_TRANSLATE_CHARS }), code: 'text_too_long' },
          { status: 400 },
        )
      }
      language = cleanLanguageName(body.target_language)
      if (!language && typeof body.conversation_id === 'string' && body.conversation_id) {
        // RLS scopes this to the caller's account.
        const { data: conversation } = await supabase
          .from('conversations')
          .select('id')
          .eq('id', body.conversation_id)
          .maybeSingle()
        if (!conversation) {
          return NextResponse.json({ error: t('common.conversationNotFound') }, { status: 404 })
        }
        conversationId = conversation.id as string
        const transcript = await buildConversationContext(supabase, conversationId)
        language = detectGuestLanguage(transcript)
      }
      if (!language) {
        return NextResponse.json({ error: t('ai.languageUnknown'), code: 'language_unknown' }, { status: 400 })
      }
      systemPrompt = buildTranslateSystemPrompt(language)
      messages = buildTranslateMessages(text, language)
    } else {
      const brief = typeof body.brief === 'string' ? body.brief.trim() : ''
      if (brief.length < MIN_BRIEF_CHARS) {
        return NextResponse.json(
          { error: t('ai.briefTooShort', { min: MIN_BRIEF_CHARS }), code: 'brief_too_short' },
          { status: 400 },
        )
      }
      if (brief.length > MAX_BRIEF_CHARS) {
        return NextResponse.json(
          { error: t('ai.textTooLong', { max: MAX_BRIEF_CHARS }), code: 'text_too_long' },
          { status: 400 },
        )
      }
      const category = isWritableCategory(body.category) ? body.category : 'Marketing'
      // Template language arrives as a Meta code (en_US, pt_BR, hi).
      // Turn it into a name the model reads reliably.
      const templateLanguage = languageNameFromCode(body.language) ?? 'English'
      templateCategory = category
      systemPrompt = buildTemplateSystemPrompt(category, templateLanguage, config.systemPrompt)
      messages = buildTemplateMessages(brief)
    }

    const { text, usage } = await generateReply({ config, systemPrompt, messages })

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
      console.error('[ai/write] usage log skipped:', logErr)
    }

    if (kind === 'translate') {
      const translated = parseTranslation(text)
      if (!translated) {
        return NextResponse.json({ error: t('ai.emptyResponse', { provider: config.provider }), code: 'empty' }, { status: 502 })
      }
      return NextResponse.json({ text: translated, language })
    }
    const draft = parseTemplateDraft(text, templateCategory)
    if (!draft) {
      return NextResponse.json({ error: t('ai.emptyResponse', { provider: config.provider }), code: 'empty' }, { status: 502 })
    }
    return NextResponse.json(draft)
  } catch (err) {
    if (err instanceof AiError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    }
    return toErrorResponse(err)
  }
}

function languageNameFromCode(code: unknown): string | null {
  if (typeof code !== 'string' || !/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(code)) return null
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(code.replace('_', '-'))
    return name && name !== code ? name : null
  } catch {
    return null
  }
}
