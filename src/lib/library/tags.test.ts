import { describe, expect, it } from 'vitest'
import { matchesFilter, usesFor } from './tags'

const hotel = { industries: ['hotel'] as const, uses: ['reservation'] as const }
const general = { industries: ['general'] as const, uses: ['feedback'] as const }
const food = { industries: ['restaurant'] as const, uses: ['sales'] as const }

describe('matchesFilter', () => {
  it('shows everything for all/all', () => {
    expect(matchesFilter(hotel, { industry: 'all', use: 'all' })).toBe(true)
  })
  it('keeps general items under every industry', () => {
    expect(matchesFilter(general, { industry: 'hotel', use: 'all' })).toBe(true)
  })
  it('hides another industry', () => {
    expect(matchesFilter(food, { industry: 'hotel', use: 'all' })).toBe(false)
  })
  it('filters by use', () => {
    expect(matchesFilter(hotel, { industry: 'hotel', use: 'feedback' })).toBe(false)
  })
})

describe('usesFor', () => {
  it('lists uses present for an industry in standard order', () => {
    expect(usesFor([hotel, general, food], 'hotel')).toEqual(['reservation', 'feedback'])
  })
})
