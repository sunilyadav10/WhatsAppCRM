/**
 * Product identity, in one place.
 *
 * Change the product name, owner or logo here and every branded
 * surface (sidebar, sign-in screens, browser tab title, favicon alt
 * text) follows. Nothing else in the app hard-codes the name.
 */
export const BRAND = {
  /** Product name shown in the sidebar, tab title and sign-in screens. */
  name: "StayLine",
  /** Company that owns and runs the product. */
  owner: "StayWise",
  ownerFull: "StayWise Consulting",
  ownerUrl: "https://staywiseconsulting.com",
  /** Public contact address for support and security reports. */
  supportEmail: "support@staywiseconsulting.com",
  /** One line under the name on the sign-in screens. */
  tagline: "Every customer conversation, handled in WhatsApp.",
  /** Laurel mark, served from /public. Transparent PNG, square. */
  logoSrc: "/brand/laurel.png",
} as const;

/** "StayLine by StayWise" */
export const BRAND_LOCKUP = `${BRAND.name} by ${BRAND.owner}`;
