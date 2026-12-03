import { describe, it, expect } from 'vitest'
import { buildSystemPrompt } from './defaults'

describe('buildSystemPrompt (auto-reply)', () => {
  const prompt = buildSystemPrompt({ userPrompt: null, mode: 'auto_reply' })

  it('tells the model to answer the latest message, not older ones', () => {
    expect(prompt).toContain("Reply to the customer's latest message")
    expect(prompt).toContain('do not answer an earlier request again')
    expect(prompt).toContain('A greeting gets a short, friendly greeting back')
  })

  it('carries no example request the model could echo back to a greeting', () => {
    // A concrete example ("sending a message somewhere else") made the
    // model answer "Hello" with "I'm unable to send messages to other chats".
    expect(prompt).not.toMatch(/sending a message somewhere else/i)
  })

  it('keeps the handoff protocol with a reason', () => {
    expect(prompt).toContain('[[HANDOFF: reason]]')
  })

  it('draft mode has none of the auto-reply rules', () => {
    const draft = buildSystemPrompt({ userPrompt: null, mode: 'draft' })
    expect(draft).not.toContain("Reply to the customer's latest message")
  })
})
