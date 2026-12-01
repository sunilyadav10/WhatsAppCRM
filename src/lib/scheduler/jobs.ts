// ============================================================
// Time-based background work, in one place.
//
// Three jobs run on a schedule:
//   1. automation steps that were waiting (Wait steps, wait-for-reply
//      timeouts, stalled runs),
//   2. the flow timeout sweep,
//   3. broadcasts scheduled for a date and time.
//
// They are called by the built-in scheduler (lib/scheduler/ticker.ts,
// started from src/instrumentation.ts) and by the secret-protected
// cron endpoints for hosts that prefer an external scheduler.
// ============================================================

import { supabaseAdmin as automationsAdmin } from '@/lib/automations/admin-client'
import {
  claimPendingExecution,
  expireAwaitingReplies,
  requeueStalledExecutions,
  resumePendingExecution,
} from '@/lib/automations/engine'
import type { AutomationContext } from '@/lib/automations/engine'
import { supabaseAdmin as flowsAdmin } from '@/lib/flows/admin-client'
import { checkRunTimeout, markRunTimedOut } from '@/lib/flows/timeout'
import { sendDueCsatSurveys } from '@/lib/csat-send'
import { dispatchWebhookEvent } from '@/lib/webhooks/deliver'
import { isWebhookEvent } from '@/lib/webhooks/events'
import { deliverBroadcast, finalizeBroadcastStatus } from '@/lib/whatsapp/broadcast-core'
import {
  claimBroadcastDelivery,
  markBroadcastSending,
  planBroadcastResume,
  releaseBroadcastDelivery,
} from '@/lib/whatsapp/broadcast-resume'

// ---- 1. automation steps ------------------------------------

export interface AutomationJobResult {
  processed: number
  expired: number
  requeued: number
  error?: string
}

/** Drain due `automation_pending_executions` rows (max 50 per call). */
export async function runDueAutomationSteps(): Promise<AutomationJobResult> {
  // Close out wait_for_reply runs whose 24h reply window lapsed. The
  // webhook already refuses to resume them; this just settles their
  // status and explains the outcome on the log.
  const expired = await expireAwaitingReplies()
  const requeued = await requeueStalledExecutions()

  const admin = automationsAdmin()
  const { data: due, error } = await admin
    .from('automation_pending_executions')
    .select('*')
    .eq('status', 'pending')
    .lte('run_at', new Date().toISOString())
    .order('run_at', { ascending: true })
    .limit(50)

  if (error) return { processed: 0, expired, requeued, error: error.message }

  let processed = 0
  for (const row of due ?? []) {
    // The claim (status = 'running') is the lock that stops two
    // overlapping callers processing the same row.
    if (!(await claimPendingExecution(row.id as string))) continue

    await resumePendingExecution({
      id: row.id as string,
      automation_id: row.automation_id as string,
      // account_id is NOT NULL on automation_pending_executions
      // post-017; the engine uses it for tenant-scoped lookups.
      account_id: row.account_id as string,
      user_id: row.user_id as string,
      contact_id: (row.contact_id as string | null) ?? null,
      log_id: (row.log_id as string | null) ?? null,
      parent_step_id: (row.parent_step_id as string | null) ?? null,
      branch: (row.branch as 'yes' | 'no' | null) ?? null,
      next_step_position: row.next_step_position as number,
      parked_step_id: (row.parked_step_id as string | null) ?? null,
      context: (row.context as AutomationContext) ?? {},
    })
    processed++
  }

  return { processed, expired, requeued }
}

// ---- 2. flow timeout sweep ----------------------------------

const TIMEOUT_SWEEP_PAGE_SIZE = 500
const TIMEOUT_SWEEP_MAX_PAGES = 20

interface TimedOutRunRow {
  id: string
  last_advanced_at: string
  fallback_policy: unknown
}

/**
 * Mark abandoned active flow runs as timed out. Without this a
 * customer who abandons a flow keeps an active run forever, which
 * blocks any new flow for them.
 */
export async function sweepTimedOutFlowRuns(
  now: Date = new Date(),
): Promise<{ swept: number; error?: string }> {
  const admin = flowsAdmin()
  let swept = 0
  for (let page = 0; page < TIMEOUT_SWEEP_MAX_PAGES; page += 1) {
    const { data: runs, error } = await admin.rpc('list_timed_out_flow_runs', {
      p_now: now.toISOString(),
      p_limit: TIMEOUT_SWEEP_PAGE_SIZE,
    })
    if (error) {
      console.error('[flows-cron] timed-out run scan failed:', error.message)
      return { swept, error: error.message }
    }

    const rows = (runs ?? []) as TimedOutRunRow[]
    let sweptThisPage = 0
    for (const r of rows) {
      const check = checkRunTimeout(r.last_advanced_at, r.fallback_policy, now)
      if (!check.timedOut) continue
      if (await markRunTimedOut(admin, r.id, check, 'stale_sweep', now)) {
        sweptThisPage += 1
      }
    }
    swept += sweptThisPage

    if (rows.length < TIMEOUT_SWEEP_PAGE_SIZE || sweptThisPage === 0) break
  }
  return { swept }
}

// ---- 3. scheduled broadcasts --------------------------------

/** Broadcasts started per scheduler call. */
const SCHEDULED_BROADCASTS_PER_TICK = 3
/** Safety cap on resume passes per broadcast in one call (1 000 each). */
const MAX_PASSES_PER_BROADCAST = 10

export interface ScheduledBroadcastResult {
  started: number
  failed: number
}

/**
 * Send broadcasts whose scheduled time has arrived.
 *
 * The wizard already stored the recipients with their frozen template
 * values, so sending is the same work as resuming an interrupted
 * campaign: claim the delivery lock, plan the pending recipients,
 * deliver, repeat until none are left.
 */
export async function sendDueScheduledBroadcasts(
  now: Date = new Date(),
): Promise<ScheduledBroadcastResult> {
  const admin = flowsAdmin()
  const { data: due, error } = await admin
    .from('broadcasts')
    .select('id, account_id')
    .eq('status', 'scheduled')
    .lte('scheduled_at', now.toISOString())
    .order('scheduled_at', { ascending: true })
    .limit(SCHEDULED_BROADCASTS_PER_TICK)

  if (error) {
    console.error('[scheduler] scheduled broadcast scan failed:', error.message)
    return { started: 0, failed: 0 }
  }

  let started = 0
  let failed = 0
  for (const row of due ?? []) {
    const id = row.id as string
    const accountId = row.account_id as string
    if (!(await claimBroadcastDelivery(admin, accountId, id, now))) continue
    started++
    try {
      await markBroadcastSending(admin, id)
      for (let pass = 0; pass < MAX_PASSES_PER_BROADCAST; pass++) {
        const { plan, remaining } = await planBroadcastResume(admin, accountId, id, 'pending')
        if (plan.planned.length > 0) await deliverBroadcast(admin, plan)
        if (remaining === 0) break
      }
      await finalizeBroadcastStatus(admin, id)
    } catch (err) {
      failed++
      console.error(
        '[scheduler] scheduled broadcast failed:',
        err instanceof Error ? err.message : err,
      )
      await finalizeBroadcastStatus(admin, id).catch(() => {})
    } finally {
      await releaseBroadcastDelivery(admin, id)
    }
  }
  return { started, failed }
}

// ---- 4. snoozed chats ---------------------------------------

/**
 * Bring snoozed chats back when their time comes and tell whoever owns
 * them. A customer message wakes a chat sooner (database trigger), and
 * the inbox already hides a snooze once its time passes, so a missed
 * tick only delays the notification.
 */
export async function wakeSnoozedConversations(): Promise<{ woken: number; error?: string }> {
  const { data, error } = await flowsAdmin().rpc('wake_snoozed_conversations', { p_limit: 200 })
  if (error) {
    console.error('[scheduler] snooze wake-up failed:', error.message)
    return { woken: 0, error: error.message }
  }
  return { woken: typeof data === 'number' ? data : 0 }
}

/** Activity log rows are kept for a year. */
export const ACTIVITY_RETENTION_DAYS = 365

/** Remove activity log rows older than the retention window. */
export async function purgeOldActivity(now: Date = new Date()): Promise<{ error?: string }> {
  const cutoff = new Date(now.getTime() - ACTIVITY_RETENTION_DAYS * 86_400_000).toISOString()
  const { error } = await flowsAdmin().from('activity_log').delete().lt('created_at', cutoff)
  if (error) {
    console.error('[scheduler] activity log purge failed:', error.message)
    return { error: error.message }
  }
  return {}
}

// ---- 6. satisfaction surveys --------------------------------

/** Ask customers to rate closed chats (accounts that switched it on). */
export async function sendCsatSurveys(): Promise<{ sent: number; failed: number; error?: string }> {
  return sendDueCsatSurveys(flowsAdmin())
}

// ---- 7. queued webhook events -------------------------------

/**
 * Deliver events the database queued (webhook_event_outbox), such as
 * contact.created for a contact added by hand, imported or created
 * through the API. Each row is handed out once; delivery itself follows
 * the usual signed, at-least-once rules of dispatchWebhookEvent.
 */
export async function deliverQueuedWebhookEvents(): Promise<{ delivered: number; error?: string }> {
  const db = flowsAdmin()
  const { data, error } = await db.rpc('claim_webhook_outbox', { p_limit: 100 })
  if (error) {
    console.error('[scheduler] queued webhook events failed:', error.message)
    return { delivered: 0, error: error.message }
  }
  const rows = (data ?? []) as { account_id: string; event: string; data: unknown }[]
  let delivered = 0
  for (const row of rows) {
    if (!isWebhookEvent(row.event)) continue
    await dispatchWebhookEvent(db, row.account_id, row.event, row.data)
    delivered++
  }
  return { delivered }
}
