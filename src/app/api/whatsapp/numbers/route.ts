import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { connectErrorResponse } from '@/lib/whatsapp/connect-number-response'
import { connectNumber } from '@/lib/whatsapp/connect-number'
import { MAX_NUMBERS, NUMBER_PUBLIC_COLUMNS, type PublicNumber } from '@/lib/whatsapp/numbers'
import { verifyPhoneNumber } from '@/lib/whatsapp/meta-api'
import { decrypt } from '@/lib/whatsapp/encryption'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/**
 * GET  /api/whatsapp/numbers (any member): the account's WhatsApp
 *      numbers, main number first. Never returns tokens.
 * POST /api/whatsapp/numbers (admin+): connect one more number.
 *      { phone_number_id, waba_id, access_token, pin?, label? }
 */
export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const { data, error } = await supabase
      .from('whatsapp_config')
      .select(NUMBER_PUBLIC_COLUMNS)
      .eq('account_id', accountId)
      .order('is_primary', { ascending: false })
      .order('created_at', { ascending: true })
    if (error) {
      console.error('[numbers GET]', error.message)
      return NextResponse.json({ error: t('numbers.loadFailed') }, { status: 500 })
    }
    const numbers = (data ?? []) as unknown as PublicNumber[]
    await fillDisplayPhones(accountId, numbers)
    return NextResponse.json({ numbers, max: MAX_NUMBERS })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/**
 * Numbers saved before display_phone existed show only their Meta id.
 * Ask Meta once for the readable number and keep it. Best effort, with
 * a short time limit, so the list always loads.
 */
async function fillDisplayPhones(accountId: string, numbers: PublicNumber[]): Promise<void> {
  const missing = numbers.filter((n) => !n.display_phone)
  if (missing.length === 0) return
  const admin = supabaseAdmin()
  await Promise.allSettled(
    missing.map(async (n) => {
      const { data } = await admin
        .from('whatsapp_config')
        .select('access_token')
        .eq('id', n.id)
        .eq('account_id', accountId)
        .maybeSingle()
      if (!data?.access_token) return
      const info = await Promise.race([
        verifyPhoneNumber({ phoneNumberId: n.phone_number_id, accessToken: decrypt(data.access_token as string) }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
      ])
      const display = info && typeof info.display_phone_number === 'string' ? info.display_phone_number : null
      if (!display) return
      n.display_phone = display
      await admin.from('whatsapp_config').update({ display_phone: display }).eq('id', n.id)
    }),
  )
}

export async function POST(request: Request) {
  try {
    const { accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`whatsapp-admin:${userId}`, RATE_LIMITS.whatsappAdmin)
    if (!limit.success) return rateLimitResponse(limit)

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) return NextResponse.json({ error: t('common.invalidRequestBody') }, { status: 400 })
    const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
    const result = await connectNumber(supabaseAdmin(), {
      accountId,
      userId,
      phoneNumberId: str(body.phone_number_id),
      wabaId: str(body.waba_id),
      accessToken: str(body.access_token),
      pin: str(body.pin) || null,
      label: str(body.label) || null,
    })
    if (!result.ok) return connectErrorResponse(result)
    return NextResponse.json({ number: result.number, registered: result.registered }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}
