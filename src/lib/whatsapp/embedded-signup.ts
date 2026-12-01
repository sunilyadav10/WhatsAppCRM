// ============================================================
// One-click WhatsApp connection (Meta Embedded Signup).
//
// The Settings page opens Meta's signup popup with the app id and the
// Embedded Signup configuration id. Meta returns a short-lived code plus
// the chosen WABA and phone number ids; the server swaps the code for a
// business token here and then connects the number as usual.
//
// Switched on only when both META_APP_ID and META_EMBEDDED_SIGNUP_CONFIG_ID
// are set (and META_APP_SECRET, which the webhook already requires).
// ============================================================

import { META_API_BASE, META_API_VERSION } from './graph-version'
import { parseAppSecrets } from './webhook-signature'

export interface EmbeddedSignupSettings {
  enabled: boolean
  appId: string | null
  configId: string | null
  graphVersion: string
}

export function embeddedSignupSettings(env: NodeJS.ProcessEnv = process.env): EmbeddedSignupSettings {
  const appId = (env.META_APP_ID ?? '').trim()
  const configId = (env.META_EMBEDDED_SIGNUP_CONFIG_ID ?? '').trim()
  const hasSecret = parseAppSecrets(env.META_APP_SECRET).length > 0
  const ok = /^\d{5,32}$/.test(appId) && /^\d{5,32}$/.test(configId) && hasSecret
  return {
    enabled: ok,
    appId: ok ? appId : null,
    configId: ok ? configId : null,
    graphVersion: META_API_VERSION,
  }
}

/** Swap the signup code for a business access token. */
export async function exchangeSignupCode(code: string, env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const settings = embeddedSignupSettings(env)
  const secret = parseAppSecrets(env.META_APP_SECRET)[0]
  if (!settings.enabled || !settings.appId || !secret) throw new Error('One-click connection is not set up')
  const url = new URL(`${META_API_BASE}/oauth/access_token`)
  url.searchParams.set('client_id', settings.appId)
  url.searchParams.set('client_secret', secret)
  url.searchParams.set('code', code)
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) })
  const data = (await response.json().catch(() => null)) as {
    access_token?: string
    error?: { message?: string }
  } | null
  if (!response.ok || !data?.access_token) {
    throw new Error(data?.error?.message || `Meta API error: ${response.status}`)
  }
  return data.access_token
}
