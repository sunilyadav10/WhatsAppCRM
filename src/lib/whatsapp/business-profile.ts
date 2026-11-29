import {
  BUSINESS_PROFILE_LIMITS,
  BUSINESS_VERTICALS,
  type BusinessProfileUpdate,
  type BusinessVertical,
} from '@/lib/whatsapp/business-profile-shared'

/** Problems the editor shows next to a field. Keys match Settings.businessProfile.errors. */
export type ProfileFieldError =
  | 'tooLong'
  | 'invalidEmail'
  | 'invalidWebsite'
  | 'tooManyWebsites'
  | 'invalidCategory'

export type ProfileValidation =
  | { ok: true; update: BusinessProfileUpdate }
  | { ok: false; field: string; error: ProfileFieldError }

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function isWebsite(value: string): boolean {
  try {
    const url = new URL(value)
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname.includes('.')
  } catch {
    return false
  }
}

/**
 * Check an editor submission against Meta's rules before sending it, so
 * the person sees which field is wrong instead of a generic Meta error.
 * Text is trimmed; empty websites are dropped.
 */
export function validateProfileUpdate(input: unknown): ProfileValidation {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const update: BusinessProfileUpdate = {}

  for (const field of ['about', 'description', 'address', 'email'] as const) {
    const value = raw[field]
    if (value === undefined) continue
    const text = typeof value === 'string' ? value.trim() : ''
    if (text.length > BUSINESS_PROFILE_LIMITS[field]) {
      return { ok: false, field, error: 'tooLong' }
    }
    if (field === 'email' && text && !EMAIL_RE.test(text)) {
      return { ok: false, field, error: 'invalidEmail' }
    }
    update[field] = text
  }

  if (raw.websites !== undefined) {
    const list = (Array.isArray(raw.websites) ? raw.websites : [])
      .map((w) => (typeof w === 'string' ? w.trim() : ''))
      .filter(Boolean)
    if (list.length > BUSINESS_PROFILE_LIMITS.websites) {
      return { ok: false, field: 'websites', error: 'tooManyWebsites' }
    }
    for (const site of list) {
      if (site.length > BUSINESS_PROFILE_LIMITS.website) {
        return { ok: false, field: 'websites', error: 'tooLong' }
      }
      if (!isWebsite(site)) return { ok: false, field: 'websites', error: 'invalidWebsite' }
    }
    update.websites = list
  }

  if (raw.vertical !== undefined && raw.vertical !== '') {
    if (!BUSINESS_VERTICALS.includes(raw.vertical as BusinessVertical)) {
      return { ok: false, field: 'vertical', error: 'invalidCategory' }
    }
    update.vertical = raw.vertical as BusinessVertical
  }

  return { ok: true, update }
}

/** Profile photo rules: Meta takes JPEG or PNG, up to 5 MB. */
export const PROFILE_PHOTO_TYPES = ['image/jpeg', 'image/png'] as const
export const PROFILE_PHOTO_MAX_BYTES = 5 * 1024 * 1024
