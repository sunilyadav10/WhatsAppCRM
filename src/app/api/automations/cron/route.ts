import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import {
  runDueAutomationSteps,
  sendDueScheduledBroadcasts,
  wakeSnoozedConversations,
  sendCsatSurveys,
  deliverQueuedWebhookEvents,
} from '@/lib/scheduler/jobs'

/**
 * Drain due `automation_pending_executions` rows. Meant to be hit
 * on a schedule (Vercel Cron / external pinger) — requires a shared
 * secret via the `x-cron-secret` header to match
 * `AUTOMATION_CRON_SECRET`.
 *
 * The claim step (status = 'running') serves as a simple lock so
 * overlapping invocations don't double-process rows. Best-effort
 * only; expensive SELECT ... FOR UPDATE is avoided in favor of a
 * two-step UPDATE-by-id.
 */
export async function GET(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET
  if (!expected) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  }
  const supplied = request.headers.get('x-cron-secret') ?? ''
  const suppliedBuf = Buffer.from(supplied)
  const expectedBuf = Buffer.from(expected)
  if (
    suppliedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(suppliedBuf, expectedBuf)
  ) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const result = await runDueAutomationSteps()
  if (result.error) return NextResponse.json({ error: result.error }, { status: 500 })
  const { processed, expired, requeued } = result

  // Scheduled broadcasts share this endpoint so an external scheduler
  // only needs to call one URL for time-based work.
  const broadcasts = await sendDueScheduledBroadcasts()
  const snoozes = await wakeSnoozedConversations()
  const csat = await sendCsatSurveys()
  const events = await deliverQueuedWebhookEvents()

  return NextResponse.json({ processed, expired, requeued, broadcasts, snoozes: snoozes.woken, csat: csat.sent, events: events.delivered })
}
