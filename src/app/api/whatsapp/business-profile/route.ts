import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import { getBusinessProfile, updateBusinessProfile } from '@/lib/whatsapp/meta-api'
import { validateProfileUpdate } from '@/lib/whatsapp/business-profile'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { loadConnectedNumber, metaMessage } from './load-config'

/** GET: the WhatsApp Business profile customers see. Any member can read it. */
export async function GET() {
  try {
    const { supabase, accountId, userId } = await getCurrentAccount()
    const limit = checkRateLimit(`business-profile:${userId}`, RATE_LIMITS.businessProfile)
    if (!limit.success) return rateLimitResponse(limit)

    const number = await loadConnectedNumber(supabase, accountId)
    if (!number) return NextResponse.json({ state: 'disconnected' })

    try {
      const profile = await getBusinessProfile(number)
      return NextResponse.json({ state: 'connected', profile })
    } catch (err) {
      console.error('[business-profile] read failed:', metaMessage(err))
      return NextResponse.json({ state: 'unavailable', error: metaMessage(err) })
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** PATCH: change profile text fields. Admins only. */
export async function PATCH(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`business-profile:${userId}`, RATE_LIMITS.businessProfile)
    if (!limit.success) return rateLimitResponse(limit)

    const body = await request.json().catch(() => null)
    const result = validateProfileUpdate(body)
    if (!result.ok) {
      return NextResponse.json({ field: result.field, error: result.error }, { status: 400 })
    }

    const number = await loadConnectedNumber(supabase, accountId)
    if (!number) return NextResponse.json({ error: 'notConnected' }, { status: 409 })

    try {
      await updateBusinessProfile({ ...number, update: result.update })
      const profile = await getBusinessProfile(number)
      return NextResponse.json({ state: 'connected', profile })
    } catch (err) {
      return NextResponse.json({ error: 'meta', message: metaMessage(err) }, { status: 502 })
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}
