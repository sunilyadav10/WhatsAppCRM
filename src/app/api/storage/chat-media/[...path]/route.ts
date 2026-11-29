import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { getT } from '@/lib/i18n/translate'
import { CHAT_MEDIA_BUCKET_ID, isSafeObjectPath } from '@/lib/storage/chat-media-url'

const t = getT('Api')

/** Browser links live briefly; the page asks again when it needs the file. */
const VIEW_TTL_SECONDS = 5 * 60

/**
 * Serve a private `chat-media` object to a signed-in team member.
 *
 * Signing runs as the caller, so the bucket's row-level policy
 * ("Members can read chat media", migration 043) decides access: a
 * member of another account gets a 404, exactly as if the file did not
 * exist. On success we redirect to a five-minute signed link.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path: segments } = await params
  const path = (segments ?? []).join('/')
  if (!isSafeObjectPath(path)) {
    return NextResponse.json({ error: t('media.pathInvalid') }, { status: 400 })
  }

  const supabase = await createClient()
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser()
  if (authError || !user) {
    return NextResponse.json({ error: t('common.unauthorized') }, { status: 401 })
  }

  const limit = checkRateLimit(`chat-media:${user.id}`, RATE_LIMITS.whatsappMedia)
  if (!limit.success) return rateLimitResponse(limit)

  const { data, error } = await supabase.storage
    .from(CHAT_MEDIA_BUCKET_ID)
    .createSignedUrl(path, VIEW_TTL_SECONDS)
  if (error || !data?.signedUrl) {
    return NextResponse.json({ error: t('media.notFound') }, { status: 404 })
  }

  return NextResponse.redirect(data.signedUrl, {
    status: 302,
    headers: {
      // Let the browser reuse the redirect for a little less than the
      // link's own lifetime, and never let a shared cache keep it.
      'Cache-Control': `private, max-age=${VIEW_TTL_SECONDS - 60}`,
      'Referrer-Policy': 'no-referrer',
    },
  })
}
