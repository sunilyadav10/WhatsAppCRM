// ============================================================
// Built-in scheduler.
//
// Runs the time-based jobs (lib/scheduler/jobs.ts) once a minute
// inside the app's own Node.js server, so Wait steps, flow timeouts
// and scheduled broadcasts work with no extra setup on a PC, a VPS,
// Docker or a managed Node host.
//
// Serverless hosts (Vercel and similar) freeze the process between
// requests, so there it is switched off automatically and the
// secret-protected cron endpoints should be called instead. Set
// INTERNAL_SCHEDULER=off to switch it off anywhere, for example when
// an external scheduler already calls those endpoints.
// ============================================================

import {
  runDueAutomationSteps,
  sendDueScheduledBroadcasts,
  sweepTimedOutFlowRuns,
  wakeSnoozedConversations,
  purgeOldActivity,
  sendCsatSurveys,
  deliverQueuedWebhookEvents,
} from './jobs'

export const TICK_INTERVAL_MS = 60_000
/** The flow sweep is cheap but needn't run every minute. */
const FLOW_SWEEP_EVERY_TICKS = 5
/** Old activity rows are cleared about once a day. */
const ACTIVITY_PURGE_EVERY_TICKS = 24 * 60

const STATE_KEY = Symbol.for('stayline.internalScheduler')

interface SchedulerState {
  timer: ReturnType<typeof setInterval> | null
  running: boolean
  ticks: number
}

type GlobalWithScheduler = typeof globalThis & { [STATE_KEY]?: SchedulerState }

/** True when this environment should run the in-process scheduler. */
export function internalSchedulerEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const flag = env.INTERNAL_SCHEDULER?.trim().toLowerCase()
  if (flag === 'off' || flag === 'false' || flag === '0') return false
  if (flag === 'on' || flag === 'true' || flag === '1') return true
  // Serverless platforms: no long-lived process to tick in. K_SERVICE is
  // set by Cloud Run, which Firebase App Hosting runs on: idle instances
  // get no CPU and scale to zero, so Cloud Scheduler calls the cron
  // endpoints there instead (docs/firebase-app-hosting.md).
  if (env.VERCEL || env.AWS_LAMBDA_FUNCTION_NAME || env.NETLIFY || env.K_SERVICE) return false
  // Background jobs need the service role; without it there is nothing to do.
  return Boolean(env.SUPABASE_SERVICE_ROLE_KEY && env.NEXT_PUBLIC_SUPABASE_URL)
}

/** One pass over every job. Never throws. */
export async function runSchedulerTick(tick: number): Promise<void> {
  const jobs: Array<[string, () => Promise<unknown>]> = [
    ['automation steps', runDueAutomationSteps],
    ['scheduled broadcasts', () => sendDueScheduledBroadcasts()],
    ['snoozed chats', () => wakeSnoozedConversations()],
    ['satisfaction surveys', () => sendCsatSurveys()],
    ['queued webhook events', () => deliverQueuedWebhookEvents()],
  ]
  if (tick % FLOW_SWEEP_EVERY_TICKS === 0) {
    jobs.push(['flow timeouts', () => sweepTimedOutFlowRuns()])
  }
  if (tick % ACTIVITY_PURGE_EVERY_TICKS === 1) {
    jobs.push(['activity log purge', () => purgeOldActivity()])
  }
  for (const [name, job] of jobs) {
    try {
      await job()
    } catch (err) {
      console.error(`[scheduler] ${name} failed:`, err instanceof Error ? err.message : err)
    }
  }
}

/**
 * Start the once-a-minute loop. Safe to call more than once (hot
 * reload in dev re-runs instrumentation); only one loop ever runs, and
 * a slow pass is never overlapped by the next one.
 */
export function startInternalScheduler(): void {
  const g = globalThis as GlobalWithScheduler
  if (g[STATE_KEY]?.timer) return
  const state: SchedulerState = { timer: null, running: false, ticks: 0 }
  g[STATE_KEY] = state

  const tick = async () => {
    if (state.running) return
    state.running = true
    try {
      await runSchedulerTick(state.ticks++)
    } finally {
      state.running = false
    }
  }

  state.timer = setInterval(tick, TICK_INTERVAL_MS)
  // Don't keep the process alive just for the scheduler.
  state.timer.unref?.()
  // First pass shortly after start-up, once the server is serving.
  setTimeout(tick, 15_000).unref?.()
  console.info('[scheduler] built-in scheduler started (every 60s)')
}
