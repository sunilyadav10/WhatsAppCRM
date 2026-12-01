import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { isUuid } from '@/lib/api/v1/pagination'
import { sendTestDelivery } from '@/lib/webhooks/deliver'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/** POST (admin+): send one signed test event to this endpoint. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`webhooks:${userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)
    const { id } = await params
    if (!isUuid(id)) return NextResponse.json({ error: t('integrations.notFound') }, { status: 404 })

    const result = await sendTestDelivery(supabase, accountId, id)
    if (result.ok) return NextResponse.json({ success: true, status: result.status })
    switch (result.reason) {
      case 'not_found':
        return NextResponse.json({ error: t('integrations.notFound') }, { status: 404 })
      case 'blocked_url':
        return NextResponse.json({ error: t('integrations.testBlocked') }, { status: 400 })
      case 'bad_secret':
        return NextResponse.json({ error: t('integrations.testBadSecret') }, { status: 500 })
      default:
        return NextResponse.json(
          { error: result.status ? t('integrations.testStatus', { status: result.status }) : t('integrations.testFailed') },
          { status: 502 },
        )
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}
