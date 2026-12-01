import { describe, expect, it } from 'vitest'
import {
  agentActionsPrompt,
  cleanAgentActions,
  contactFactsBlock,
  extractAgentActions,
  hasAgentActions,
  resolveAgentActions,
} from './agent-actions'

const tags = [
  { id: 't1', name: 'VIP' },
  { id: 't2', name: 'Interested' },
]
const teams = [{ id: 'team1', name: 'Billing' }]

describe('cleanAgentActions', () => {
  it('keeps known actions once, in order', () => {
    expect(cleanAgentActions(['close_chat', 'add_tag', 'nope', 'add_tag'])).toEqual(['add_tag', 'close_chat'])
    expect(cleanAgentActions(null)).toEqual([])
  })
})

describe('extractAgentActions', () => {
  it('strips markers and reads requests', () => {
    const { text, requested } = extractAgentActions(
      'Thanks, our billing team will reply shortly.\n[[TAG: vip]]\n[[TEAM: Billing]]\n[[TAG:VIP]]',
    )
    expect(text).toBe('Thanks, our billing team will reply shortly.')
    expect(requested).toEqual({ tags: ['vip'], team: 'Billing', close: false })
  })

  it('reads close and leaves plain text alone', () => {
    expect(extractAgentActions('You are welcome, goodbye!\n[[CLOSE]]')).toEqual({
      text: 'You are welcome, goodbye!',
      requested: { tags: [], team: null, close: true },
    })
    expect(extractAgentActions('Hello [there]').text).toBe('Hello [there]')
  })

  it('returns empty text when only a marker came back', () => {
    expect(extractAgentActions('[[TEAM: Billing]]').text).toBe('')
  })
})

describe('resolveAgentActions', () => {
  it('honours only switched-on actions and real names', () => {
    const requested = { tags: ['vip', 'Made up'], team: 'Billing', close: true }
    expect(resolveAgentActions(requested, [], { tags, teams })).toEqual({ tags: [], team: null, close: false })
    const all = resolveAgentActions(requested, ['add_tag', 'route_team', 'close_chat'], { tags, teams })
    expect(all.tags).toEqual([{ id: 't1', name: 'VIP' }])
    expect(all.team).toEqual({ id: 'team1', name: 'Billing' })
    // A routed chat stays open for the team.
    expect(all.close).toBe(false)
    expect(hasAgentActions(all)).toBe(true)
  })

  it('closes when asked and allowed, with no team', () => {
    const r = resolveAgentActions({ tags: [], team: 'Sales', close: true }, ['route_team', 'close_chat'], { tags, teams })
    expect(r).toEqual({ tags: [], team: null, close: true })
  })

  it('caps tags at three', () => {
    const many = Array.from({ length: 5 }, (_, i) => ({ id: `x${i}`, name: `T${i}` }))
    const r = resolveAgentActions({ tags: many.map((t) => t.name), team: null, close: false }, ['add_tag'], {
      tags: many,
      teams: [],
    })
    expect(r.tags).toHaveLength(3)
  })
})

describe('contactFactsBlock', () => {
  it('lists only what is known', () => {
    expect(contactFactsBlock({})).toBeNull()
    expect(
      contactFactsBlock({
        name: 'Asha',
        email: '',
        country: 'IN',
        tags: ['VIP'],
        fields: [{ name: 'Room', value: '204' }],
        deals: [{ title: 'Suite upgrade', stage: 'Quoted' }],
      }),
    ).toBe('Name: Asha\nCountry: IN\nTags: VIP\nRoom: 204\nOpen deal: Suite upgrade, stage Quoted')
  })
})

describe('agentActionsPrompt', () => {
  it('is null when nothing applies', () => {
    expect(agentActionsPrompt({ allowed: [], tags: ['VIP'], teams: [], contact: 'Name: A' })).toBeNull()
    expect(agentActionsPrompt({ allowed: ['add_tag'], tags: [], teams: [], contact: null })).toBeNull()
  })

  it('teaches each enabled action with the allowed names', () => {
    const prompt = agentActionsPrompt({
      allowed: ['contact_details', 'add_tag', 'route_team', 'close_chat'],
      tags: ['VIP'],
      teams: ['Billing'],
      contact: 'Name: Asha',
    })!
    expect(prompt).toContain('Name: Asha')
    expect(prompt).toContain('[[TAG: name]]')
    expect(prompt).toContain('"VIP"')
    expect(prompt).toContain('[[TEAM: name]]')
    expect(prompt).toContain('"Billing"')
    expect(prompt).toContain('[[CLOSE]]')
  })
})
