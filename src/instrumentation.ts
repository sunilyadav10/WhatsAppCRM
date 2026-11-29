/**
 * Runs once when the Next.js server starts. Starts the built-in
 * scheduler for automation waits, flow timeouts and scheduled
 * broadcasts (see lib/scheduler/ticker.ts). Node.js runtime only.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { internalSchedulerEnabled, startInternalScheduler } = await import('./lib/scheduler/ticker')
  if (internalSchedulerEnabled()) startInternalScheduler()
}
