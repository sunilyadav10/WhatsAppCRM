import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { encrypt } from '@/lib/whatsapp/encryption'
import { normalizeEvents } from '@/lib/webhooks/events'
import {
  WEBHOOK_PUBLIC_COLUMNS,
  checkWebhookUrl,
  generateWebhookSecret,
  serializeWebhookEndpoint,
} from '@/lib/webhooks/endpoints'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/** Most endpoints an account may register from Settings. */
const MAX_ENDPOINTS = 20

/**
 * GET  /api/integrations/webhooks (admin+): event webhooks for Zapier,
 *      Make or the account's own server.
 * POST /api/integrations/webhooks (admin+): { url, events[] }. Returns
 *      the signing secret once.
 */
export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const { data, error } = await supabase
      .from('webhook_endpoints')
      .select(WEBHOOK_PUBLIC_COLUMNS)
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
    if (error) {
      console.error('[integrations/webhooks GET]', error.message)
      return NextResponse.json({ error: t('integrations.loadFailed') }, { status: 500 })
    }
    return NextResponse.json({
      endpoints: (data ?? []).map((r) => serializeWebhookEndpoint(r as Record<string, unknown>)),
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`webhooks:${userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)

    const body = (await request.json().catch(() => null)) as { url?: unknown; events?: unknown } | null
    if (!body) return NextResponse.json({ error: t('common.invalidRequestBody') }, { status: 400 })
    const urlCheck = checkWebhookUrl(body.url)
    if (!urlCheck.ok) return NextResponse.json({ error: t('integrations.urlInvalid') }, { status: 400 })
    const events = normalizeEvents(body.events)
    if (!events) return NextResponse.json({ error: t('integrations.eventsRequired') }, { status: 400 })

    const { count } = await supabase
      .from('webhook_endpoints')
      .select('id', { count: 'exact', head: true })
      .eq('account_id', accountId)
    if ((count ?? 0) >= MAX_ENDPOINTS) {
      return NextResponse.json({ error: t('integrations.tooMany', { max: MAX_ENDPOINTS }) }, { status: 409 })
    }

    const secret = generateWebhookSecret()
    const { data, error } = await supabase
      .from('webhook_endpoints')
      .insert({ account_id: accountId, created_by: userId, url: urlCheck.url, secret: encrypt(secret), events })
      .select(WEBHOOK_PUBLIC_COLUMNS)
      .single()
    if (error || !data) {
      console.error('[integrations/webhooks POST]', error?.message)
      return NextResponse.json({ error: t('integrations.saveFailed') }, { status: 500 })
    }
    return NextResponse.json(
      { endpoint: serializeWebhookEndpoint(data as Record<string, unknown>), secret },
      { status: 201 },
    )
  } catch (err) {
    return toErrorResponse(err)
  }
}
