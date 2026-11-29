import { describe, expect, it, vi, beforeEach } from 'vitest'

vi.mock('./generate', () => ({ generateReply: vi.fn() }))
vi.mock('./context', () => ({ buildConversationContext: vi.fn() }))
vi.mock('./knowledge', () => ({ retrieveKnowledge: vi.fn(async () => []) }))
vi.mock('./usage', () => ({ logAiUsage: vi.fn(async () => undefined) }))

import { generateReply } from './generate'
import { buildConversationContext } from './context'
import {
  ASK_AI_DEFAULT_VAR,
  ASK_AI_MAX_SAVED,
  buildReplyPrompt,
  buildSavePrompt,
  cleanSavedAnswer,
  readAskAiConfig,
  runAskAi,
} from './ask-ai'
import type { AiConfig } from './types'

const config: AiConfig = {
  provider: 'openai',
  model: 'gpt-test',
  baseUrl: null,
  apiKey: 'k',
  systemPrompt: 'We sell bikes.',
  isActive: true,
  autoReplyEnabled: false,
  autoReplyMaxPerConversation: 5,
  handoffAgentId: null,
  embeddingsApiKey: null,
}
const db = {} as never

beforeEach(() => {
  vi.mocked(generateReply).mockReset()
  vi.mocked(buildConversationContext).mockReset()
})

describe('readAskAiConfig', () => {
  it('defaults to reply and the default variable', () => {
    expect(readAskAiConfig({ instructions: 'Hi' })).toEqual({
      instructions: 'Hi',
      output: 'reply',
      varKey: ASK_AI_DEFAULT_VAR,
    })
  })
  it('keeps a valid variable and rejects an unsafe one', () => {
    expect(readAskAiConfig({ output: 'save', var_key: 'intent' }).varKey).toBe('intent')
    expect(readAskAiConfig({ output: 'save', var_key: '1bad key' }).varKey).toBe(ASK_AI_DEFAULT_VAR)
    expect(readAskAiConfig(null).instructions).toBe('')
  })
})

describe('cleanSavedAnswer', () => {
  it('keeps the first line without quotes', () => {
    expect(cleanSavedAnswer('"yes"\nBecause they asked')).toBe('yes')
    expect(cleanSavedAnswer('\n\n  booking  ')).toBe('booking')
  })
  it('caps the length', () => {
    expect(cleanSavedAnswer('x'.repeat(2000))).toHaveLength(ASK_AI_MAX_SAVED)
  })
})

describe('prompts', () => {
  it('reply prompt carries the business context, instructions and collected details', () => {
    const { systemPrompt, messages } = buildReplyPrompt(
      config,
      'Ask for their size.',
      [{ role: 'user', content: 'Do you have red bikes?' }],
      [],
      { size: '', colour: 'red' },
    )
    expect(systemPrompt).toContain('We sell bikes.')
    expect(systemPrompt).toContain('Ask for their size.')
    expect(systemPrompt).toContain('- colour: red')
    expect(systemPrompt).not.toContain('- size')
    expect(messages).toHaveLength(1)
  })
  it('reply prompt has an opening turn when there are no messages', () => {
    expect(buildReplyPrompt(config, 'Say hi', [], []).messages[0].role).toBe('user')
  })
  it('save prompt puts the transcript in one user turn and asks for the result only', () => {
    const { systemPrompt, messages } = buildSavePrompt(
      'Is this a booking? yes or no',
      [
        { role: 'assistant', content: 'Hello' },
        { role: 'user', content: 'I want a table' },
      ],
      [],
    )
    expect(systemPrompt).toContain('result only')
    expect(messages).toHaveLength(1)
    expect(messages[0].content).toContain('Business: Hello')
    expect(messages[0].content).toContain('Customer: I want a table')
  })
})

describe('runAskAi', () => {
  it('refuses when instructions are empty', async () => {
    await expect(
      runAskAi({ db, accountId: 'a', conversationId: null, instructions: '  ', output: 'reply', loadConfig: async () => config }),
    ).rejects.toThrow(/instructions/)
  })

  it('refuses when AI is not set up', async () => {
    await expect(
      runAskAi({ db, accountId: 'a', conversationId: null, instructions: 'x', output: 'reply', loadConfig: async () => null }),
    ).rejects.toThrow(/not set up/)
    expect(generateReply).not.toHaveBeenCalled()
  })

  it('returns a cleaned answer in save mode', async () => {
    vi.mocked(buildConversationContext).mockResolvedValue([{ role: 'user', content: 'book a room' }])
    vi.mocked(generateReply).mockResolvedValue({ text: 'Yes.\nextra', handoff: false, usage: null })
    const r = await runAskAi({
      db,
      accountId: 'acct-save',
      conversationId: 'c1',
      instructions: 'Booking? yes or no',
      output: 'save',
      loadConfig: async () => config,
    })
    expect(r.text).toBe('Yes.')
  })

  it('falls back to the trigger message when the conversation has no text', async () => {
    vi.mocked(buildConversationContext).mockResolvedValue([])
    vi.mocked(generateReply).mockResolvedValue({ text: 'Hello there', handoff: false, usage: null })
    await runAskAi({
      db,
      accountId: 'acct-reply',
      conversationId: 'c1',
      instructions: 'Greet them',
      output: 'reply',
      messageText: 'hi',
      loadConfig: async () => config,
    })
    const call = vi.mocked(generateReply).mock.calls[0][0]
    expect(call.messages).toEqual([{ role: 'user', content: 'hi' }])
  })

  it('treats an empty answer as a failure', async () => {
    vi.mocked(buildConversationContext).mockResolvedValue([])
    vi.mocked(generateReply).mockResolvedValue({ text: '   ', handoff: false, usage: null })
    await expect(
      runAskAi({ db, accountId: 'acct-empty', conversationId: null, instructions: 'x', output: 'reply', loadConfig: async () => config }),
    ).rejects.toThrow(/empty/)
  })
})
