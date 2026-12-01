import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { connectNumber } from '@/lib/whatsapp/connect-number'
import { embeddedSignupSettings, exchangeSignupCode } from '@/lib/whatsapp/embedded-signup'
import { connectErrorResponse } from '@/lib/whatsapp/connect-number-response'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/**
 * GET (admin+): whether one-click connection is switched on, with the
 * public ids the Facebook popup needs. Nothing here is secret.
 */
export async function GET() {
  try {
    await requireRole('admin')
    return NextResponse.json(embeddedSignupSettings())
  } catch (err) {
    return toErrorResponse(err)
  }
}

/**
 * POST (admin+): { code, phone_number_id, waba_id, pin, label? } from the
 * finished Facebook popup. Swaps the code for a token and connects the
 * number (the first one becomes the main number).
 */
export async function POST(request: Request) {
  try {
    const { accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`whatsapp-admin:${userId}`, RATE_LIMITS.whatsappAdmin)
    if (!limit.success) return rateLimitResponse(limit)
    if (!embeddedSignupSettings().enabled) {
      return NextResponse.json({ error: t('numbers.signupOff') }, { status: 404 })
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
    const code = str(body?.code)
    if (!body || !code || code.length > 2048) {
      return NextResponse.json({ error: t('common.invalidRequestBody') }, { status: 400 })
    }

    let accessToken: string
    try {
      accessToken = await exchangeSignupCode(code)
    } catch (err) {
      console.error('[embedded-signup] code exchange failed:', err instanceof Error ? err.message : err)
      return NextResponse.json({ error: t('numbers.signupExchangeFailed') }, { status: 502 })
    }

    const result = await connectNumber(supabaseAdmin(), {
      accountId,
      userId,
      phoneNumberId: str(body.phone_number_id),
      wabaId: str(body.waba_id),
      accessToken,
      pin: str(body.pin) || null,
      label: str(body.label) || null,
    })
    if (!result.ok) return connectErrorResponse(result)
    return NextResponse.json({ number: result.number, registered: result.registered }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}
