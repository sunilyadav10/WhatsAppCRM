// Client-safe pieces of WhatsApp forms (see forms.ts).

export interface PublishedForm {
  id: string
  name: string
  categories: string[]
}

/** Limits Meta puts on the flow message. */
export const FORM_LIMITS = {
  bodyMax: 1024,
  ctaMax: 20,
  headerMax: 60,
} as const
