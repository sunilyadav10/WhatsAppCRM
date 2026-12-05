import { after } from 'next/server'

/**
 * Work that should happen "after the response" (webhook processing,
 * audit writes, outbound sends) used to go straight into Next's
 * `after()`. That is right on Vercel and on a plain Node server, where
 * the process keeps full CPU until the callback resolves.
 *
 * On Cloud Run (which Firebase App Hosting uses) with request-based
 * billing, the instance gets almost no CPU once the response is sent.
 * `after()` callbacks still run, but they crawl: an inbound WhatsApp
 * message took ~95 s to get its AI reply. Turning on "CPU always
 * allocated" fixes it but costs more, so on Cloud Run we run the task
 * inline, before the response is returned, instead.
 *
 * Detection: Cloud Run sets `K_SERVICE` on every instance.
 * Override with `AFTER_RESPONSE_MODE=inline` or `AFTER_RESPONSE_MODE=defer`.
 */
export function shouldRunInline(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const mode = env.AFTER_RESPONSE_MODE?.trim().toLowerCase()
  if (mode === 'inline') return true
  if (mode === 'defer') return false
  return Boolean(env.K_SERVICE)
}

/**
 * Run `task` after the response (via `after()`) or, on Cloud Run, inline
 * before it. Always `await` the call before returning the response.
 * Inline errors are logged and swallowed so the caller's response is
 * never affected, matching how a failing `after()` callback behaves.
 */
export async function runAfterResponse(
  task: () => Promise<unknown> | unknown,
): Promise<void> {
  if (!shouldRunInline()) {
    after(task)
    return
  }
  try {
    await task()
  } catch (error) {
    console.error('[after-response] inline task failed:', error)
  }
}
