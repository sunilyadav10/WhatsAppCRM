import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'

const sendText = vi.fn()
vi.mock('./meta-send', () => ({ engineSendText: (a: unknown) => sendText(a) }))
vi.mock('@/lib/ai/context', () => ({
  buildConversationContext: async () => [
    { role: 'assistant', content: 'Are you an existing customer or new here?' },
    { role: 'user', content: 'New customer' },
  ],
}))

import { announceFlowHandoff } from './handoff-notice'

function fakeDb(handoffMessage: string | null) {
  const updates: Record<string, unknown>[] = []
  const rpcs: { fn: string; args: Record<string, unknown> }[] = []
  const db = {
    from: (table: string) => {
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({
          data: table === 'ai_configs' ? { handoff_message: handoffMessage } : null,
          error: null,
        }),
        update: (row: Record<string, unknown>) => {
          updates.push(row)
          return { eq: async () => ({ error: null }) }
        },
      }
      return chain
    },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      rpcs.push({ fn, args })
      return { data: 1, error: null }
    },
  }
  return { db: db as unknown as SupabaseClient, updates, rpcs }
}

const base = {
  accountId: 'acc-1',
  userId: 'user-1',
  conversationId: 'conv-1',
  contactId: 'contact-1',
}

describe('announceFlowHandoff', () => {
  beforeEach(() => sendText.mockReset())

  it('acknowledges the customer, pauses the AI with the reason, and notifies staff', async () => {
    const { db, updates, rpcs } = fakeDb(null)
    await announceFlowHandoff(db, { ...base, note: 'New customer, share pricing' })

    expect(sendText).toHaveBeenCalledTimes(1)
    expect(sendText.mock.calls[0][0].text).toMatch(/passing this to a colleague/)
    expect(updates[0].ai_autoreply_disabled).toBe(true)
    expect(String(updates[0].ai_handoff_summary)).toContain('A flow handed the chat to a person')
    expect(String(updates[0].ai_handoff_summary)).toContain('New customer, share pricing')
    expect(rpcs.map((r) => r.fn)).toEqual(['notify_ai_handoff'])
    expect(rpcs[0].args.p_conversation).toBe('conv-1')
  })

  it("uses the admin's handoff message when one is set", async () => {
    const { db } = fakeDb('Thanks, our front desk will reply soon.')
    await announceFlowHandoff(db, base)
    expect(sendText.mock.calls[0][0].text).toBe('Thanks, our front desk will reply soon.')
  })

  it('still pauses and notifies when the send fails', async () => {
    sendText.mockRejectedValueOnce(new Error('window closed'))
    const { db, updates, rpcs } = fakeDb(null)
    await announceFlowHandoff(db, base)
    expect(updates).toHaveLength(1)
    expect(rpcs).toHaveLength(1)
  })

  it('does nothing without a conversation', async () => {
    const { db, updates } = fakeDb(null)
    await announceFlowHandoff(db, { ...base, conversationId: null })
    expect(sendText).not.toHaveBeenCalled()
    expect(updates).toHaveLength(0)
  })
})
