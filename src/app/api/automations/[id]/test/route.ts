import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { runAutomationTest } from '@/lib/automations/engine'
import { getT } from '@/lib/i18n/translate'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'

const t = getT('Api')

/**
 * POST /api/automations/:id/test  { contact_id, message_text? }
 *
 * Runs the automation now for one contact, so it can be tried before it
 * goes live. Sends real messages, so it needs the agent role and shares
 * the manual-trigger rate limit.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole('agent')
    const limit = checkRateLimit(`automation-trigger:${ctx.userId}`, RATE_LIMITS.automationTrigger)
    if (!limit.success) return rateLimitResponse(limit)

    const { id } = await params
    const body = (await request.json().catch(() => null)) as {
      contact_id?: unknown
      message_text?: unknown
    } | null
    const contactId = typeof body?.contact_id === 'string' ? body.contact_id : ''
    if (!contactId) {
      return NextResponse.json({ error: t('automations.testContactRequired') }, { status: 400 })
    }
    const messageText =
      typeof body?.message_text === 'string' ? body.message_text.slice(0, 4096) : undefined

    const result = await runAutomationTest({
      accountId: ctx.accountId,
      automationId: id,
      contactId,
      messageText,
    })
    if (!result.ok) {
      const key = result.reason === 'not_found' ? 'common.notFound' : 'automations.testContactNotFound'
      return NextResponse.json({ error: t(key) }, { status: 404 })
    }

    const { data: log } = result.logId
      ? await ctx.supabase
          .from('automation_logs')
          .select('id, status, error_message, steps_executed')
          .eq('id', result.logId)
          .eq('account_id', ctx.accountId)
          .maybeSingle()
      : { data: null }
    return NextResponse.json({ log })
  } catch (err) {
    return toErrorResponse(err)
  }
}
