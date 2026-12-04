import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { purgeOldActivity } from '@/lib/scheduler/jobs'

/**
 * Daily housekeeping: clears activity log rows past their retention.
 *
 * The built-in scheduler does this about once a day. On hosts where it
 * is off (Firebase App Hosting, Vercel), call this once a day from an
 * external scheduler with the `x-cron-secret` header, the same secret as
 * /api/automations/cron and /api/flows/cron.
 */
export async function GET(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET
  if (!expected) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  }
  const supplied = Buffer.from(request.headers.get('x-cron-secret') ?? '')
  const expectedBuf = Buffer.from(expected)
  if (supplied.length !== expectedBuf.length || !timingSafeEqual(supplied, expectedBuf)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const result = await purgeOldActivity()
  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}
