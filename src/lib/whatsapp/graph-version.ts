/**
 * The one place the Meta Graph API version is set.
 *
 * Meta retires each version about two years after release (v21.0 stops
 * working on 21 January 2027), so every Graph call in the app builds its
 * address from here. To try a newer version without a code change, set
 * META_GRAPH_API_VERSION (for example `v27.0`) and restart.
 */
export const DEFAULT_META_API_VERSION = 'v26.0'

export function resolveMetaApiVersion(raw: string | undefined): string {
  const value = raw?.trim()
  return value && /^v\d{2,3}\.\d$/.test(value) ? value : DEFAULT_META_API_VERSION
}

export const META_API_VERSION = resolveMetaApiVersion(process.env.META_GRAPH_API_VERSION)
export const META_API_BASE = `https://graph.facebook.com/${META_API_VERSION}`
