/**
 * Business profile constants and types, free of server imports so the
 * settings card can use them in the browser.
 */

/** Business categories Meta accepts for `vertical`. */
export const BUSINESS_VERTICALS = [
  'OTHER',
  'AUTO',
  'BEAUTY',
  'APPAREL',
  'EDU',
  'ENTERTAIN',
  'EVENT_PLAN',
  'FINANCE',
  'GROCERY',
  'GOVT',
  'HOTEL',
  'HEALTH',
  'NONPROFIT',
  'PROF_SERVICES',
  'RETAIL',
  'TRAVEL',
  'RESTAURANT',
] as const
export type BusinessVertical = (typeof BUSINESS_VERTICALS)[number]

/** Meta's field limits for the business profile. */
export const BUSINESS_PROFILE_LIMITS = {
  about: 139,
  description: 512,
  address: 256,
  email: 128,
  website: 256,
  websites: 2,
} as const

export interface BusinessProfile {
  about: string
  description: string
  address: string
  email: string
  websites: string[]
  vertical: string
  profilePictureUrl: string | null
}

export interface BusinessProfileUpdate {
  about?: string
  description?: string
  address?: string
  email?: string
  websites?: string[]
  vertical?: BusinessVertical
  /** Handle from uploadResumableMedia for a new profile photo. */
  profilePictureHandle?: string
}
