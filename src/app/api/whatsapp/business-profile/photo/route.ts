import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import {
  getBusinessProfile,
  updateBusinessProfile,
  uploadResumableMedia,
} from '@/lib/whatsapp/meta-api'
import { PROFILE_PHOTO_MAX_BYTES, PROFILE_PHOTO_TYPES } from '@/lib/whatsapp/business-profile'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { loadConnectedNumber, metaMessage } from '../load-config'

/**
 * POST multipart `file`: replace the WhatsApp profile photo. Meta needs
 * the image uploaded through the app-scoped Resumable Upload API first,
 * so META_APP_ID must be set. Admins only.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`business-profile:${userId}`, RATE_LIMITS.businessProfile)
    if (!limit.success) return rateLimitResponse(limit)

    const appId = process.env.META_APP_ID
    if (!appId) return NextResponse.json({ error: 'appIdMissing' }, { status: 409 })

    const form = await request.formData().catch(() => null)
    const file = form?.get('file')
    if (!(file instanceof File)) return NextResponse.json({ error: 'noFile' }, { status: 400 })
    if (!(PROFILE_PHOTO_TYPES as readonly string[]).includes(file.type)) {
      return NextResponse.json({ error: 'photoType' }, { status: 400 })
    }
    if (file.size > PROFILE_PHOTO_MAX_BYTES) {
      return NextResponse.json({ error: 'photoSize' }, { status: 400 })
    }

    const number = await loadConnectedNumber(supabase, accountId)
    if (!number) return NextResponse.json({ error: 'notConnected' }, { status: 409 })

    try {
      const { handle } = await uploadResumableMedia({
        appId,
        accessToken: number.accessToken,
        fileName: file.name || 'profile.jpg',
        mimeType: file.type,
        bytes: new Uint8Array(await file.arrayBuffer()),
      })
      await updateBusinessProfile({ ...number, update: { profilePictureHandle: handle } })
      const profile = await getBusinessProfile(number)
      return NextResponse.json({ state: 'connected', profile })
    } catch (err) {
      return NextResponse.json({ error: 'meta', message: metaMessage(err) }, { status: 502 })
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}
