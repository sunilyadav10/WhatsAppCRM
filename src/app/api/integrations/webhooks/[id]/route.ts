import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { isUuid } from '@/lib/api/v1/pagination'
import { normalizeEvents } from '@/lib/webhooks/events'
import { WEBHOOK_PUBLIC_COLUMNS, serializeWebhookEndpoint } from '@/lib/webhooks/endpoints'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

type Ctx = { params: Promise<{ id: string }> }

/** PATCH (admin+): { is_active?, events? }. Turning back on clears the failure streak. */
export async function PATCH(request: Request, { params }: Ctx) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`webhooks:${userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)
    const { id } = await params
    if (!isUuid(id)) return NextResponse.json({ error: t('integrations.notFound') }, { status: 404 })

    const body = (await request.json().catch(() => null)) as { is_active?: unknown; events?: unknown } | null
    if (!body) return NextResponse.json({ error: t('common.invalidRequestBody') }, { status: 400 })
    const patch: Record<string, unknown> = {}
    if (typeof body.is_active === 'boolean') {
      patch.is_active = body.is_active
      if (body.is_active) patch.failure_count = 0
    }
    if ('events' in body) {
      const events = normalizeEvents(body.events)
      if (!events) return NextResponse.json({ error: t('integrations.eventsRequired') }, { status: 400 })
      patch.events = events
    }
    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: t('common.invalidRequestBody') }, { status: 400 })
    }
    const { data, error } = await supabase
      .from('webhook_endpoints')
      .update(patch)
      .eq('id', id)
      .eq('account_id', accountId)
      .select(WEBHOOK_PUBLIC_COLUMNS)
      .maybeSingle()
    if (error) {
      console.error('[integrations/webhooks PATCH]', error.message)
      return NextResponse.json({ error: t('integrations.saveFailed') }, { status: 500 })
    }
    if (!data) return NextResponse.json({ error: t('integrations.notFound') }, { status: 404 })
    return NextResponse.json({ endpoint: serializeWebhookEndpoint(data as Record<string, unknown>) })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** DELETE (admin+): remove an endpoint. */
export async function DELETE(_request: Request, { params }: Ctx) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const { id } = await params
    if (!isUuid(id)) return NextResponse.json({ error: t('integrations.notFound') }, { status: 404 })
    const { data, error } = await supabase
      .from('webhook_endpoints')
      .delete()
      .eq('id', id)
      .eq('account_id', accountId)
      .select('id')
    if (error) {
      console.error('[integrations/webhooks DELETE]', error.message)
      return NextResponse.json({ error: t('integrations.saveFailed') }, { status: 500 })
    }
    if (!data || data.length === 0) {
      return NextResponse.json({ error: t('integrations.notFound') }, { status: 404 })
    }
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
