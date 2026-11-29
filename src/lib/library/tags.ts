/**
 * Tags shared by every ready-made item in StayLine: message templates,
 * automations and flows. An item names the industries it suits and what
 * it is used for, so pickers can filter by business type and job.
 *
 * To add an industry or use, append it here and add its label under
 * `Library.industries` / `Library.uses` in messages/*.json. Nothing else
 * needs to change. Industry modules (such as a future hotel edition)
 * can ship their own items with these same tags.
 */
export const INDUSTRIES = ['general', 'restaurant', 'hotel'] as const
export type Industry = (typeof INDUSTRIES)[number]

export const USES = [
  'welcome',
  'sales',
  'booking',
  'reservation',
  'profile',
  'support',
  'feedback',
  'marketing',
] as const
export type Use = (typeof USES)[number]

export interface LibraryTags {
  industries: readonly Industry[]
  uses: readonly Use[]
}

export interface LibraryFilter {
  industry: Industry | 'all'
  use: Use | 'all'
}

/**
 * True when an item matches the filter. Items tagged `general` show
 * under every industry, because a welcome message or feedback request
 * suits a hotel as much as a shop.
 */
export function matchesFilter(tags: LibraryTags, filter: LibraryFilter): boolean {
  const industryOk =
    filter.industry === 'all' ||
    tags.industries.includes(filter.industry) ||
    tags.industries.includes('general')
  const useOk = filter.use === 'all' || tags.uses.includes(filter.use)
  return industryOk && useOk
}

/** Uses that appear in at least one item for the chosen industry, in USES order. */
export function usesFor(items: readonly LibraryTags[], industry: Industry | 'all'): Use[] {
  const present = new Set<Use>()
  for (const item of items) {
    if (matchesFilter(item, { industry, use: 'all' })) item.uses.forEach((u) => present.add(u))
  }
  return USES.filter((u) => present.has(u))
}
