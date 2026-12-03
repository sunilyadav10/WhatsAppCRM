import { describe, it, expect } from 'vitest'
import { buildHandoffSummary } from './handoff'

describe('buildHandoffSummary', () => {
  it('notes the reply count and quotes the last customer message', () => {
    const summary = buildHandoffSummary({
      messages: [
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: 'Hello! How can I help?' },
        { role: 'user', content: 'I want a refund' },
      ],
      replyCount: 2,
    })
    expect(summary).toBe(
      'AI agent handed off after 2 replies. Reason: it could not answer the last message on its own. Last customer message: “I want a refund”',
    )
  })

  it('uses the singular "reply" for a count of one', () => {
    const summary = buildHandoffSummary({
      messages: [{ role: 'user', content: 'help' }],
      replyCount: 1,
    })
    expect(summary).toContain('after 1 reply.')
  })

  it('says "without replying" when the bot bailed on the first inbound', () => {
    const summary = buildHandoffSummary({
      messages: [{ role: 'user', content: 'agent please' }],
      replyCount: 0,
    })
    expect(summary).toContain('handed off without replying.')
    expect(summary).toContain('“agent please”')
  })

  it('picks the most recent customer turn, ignoring assistant turns', () => {
    const summary = buildHandoffSummary({
      messages: [
        { role: 'user', content: 'first' },
        { role: 'user', content: 'second' },
        { role: 'assistant', content: 'a reply' },
      ],
      replyCount: 1,
    })
    expect(summary).toContain('“second”')
  })

  it('collapses whitespace and truncates a long message', () => {
    const long = 'x'.repeat(300)
    const summary = buildHandoffSummary({
      messages: [{ role: 'user', content: long }],
      replyCount: 0,
    })
    expect(summary).toContain('…')
    // 160-char cap on the quote; the whole note stays well under 320.
    expect(summary.length).toBeLessThan(320)
  })

  it('degrades gracefully when there is no customer message', () => {
    const summary = buildHandoffSummary({
      messages: [{ role: 'assistant', content: 'greeting' }],
      replyCount: 0,
    })
    expect(summary).toBe(
      'AI agent handed off without replying. Reason: it could not answer the last message on its own.',
    )
  })

  it('states the reason the model gave', () => {
    const summary = buildHandoffSummary({
      messages: [{ role: 'user', content: 'refund please' }],
      replyCount: 3,
      reason: 'asked for a refund.',
    })
    expect(summary).toBe(
      'AI agent handed off after 3 replies. Reason: asked for a refund. Last customer message: “refund please”',
    )
  })

  it('says the reply limit was reached, not that the bot could not help', () => {
    const summary = buildHandoffSummary({
      messages: [{ role: 'user', content: 'one more thing' }],
      replyCount: 20,
      kind: 'cap',
      max: 20,
    })
    expect(summary).toBe(
      'AI agent reached its limit of 20 replies for this customer session and stopped replying. Last customer message: “one more thing”',
    )
    expect(summary).not.toContain('handed off')
  })

  it('names the team a chat was passed to', () => {
    const summary = buildHandoffSummary({
      messages: [{ role: 'user', content: 'I want to book' }],
      replyCount: 1,
      kind: 'team',
      team: 'Reservations',
    })
    expect(summary).toBe(
      'AI agent passed the chat to the Reservations team after 1 reply. Last customer message: “I want to book”',
    )
  })

  it('contains no emoji', () => {
    const summary = buildHandoffSummary({ messages: [], replyCount: 2 })
    expect(summary).not.toMatch(/\p{Extended_Pictographic}/u)
  })

  it('describes a flow handoff with the node note', () => {
    const out = buildHandoffSummary({
      messages: [{ role: 'user', content: 'New customer' }],
      replyCount: 0,
      kind: 'flow',
      reason: 'New customer, share pricing.',
    })
    expect(out).toBe(
      'A flow handed the chat to a person. Note: New customer, share pricing. Last customer message: “New customer”',
    )
  })

  it('describes a flow handoff without a note', () => {
    expect(
      buildHandoffSummary({ messages: [], replyCount: 0, kind: 'flow' }),
    ).toBe('A flow handed the chat to a person.')
  })
})
