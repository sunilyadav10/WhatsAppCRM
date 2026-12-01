import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  due: [] as { id: string; account_id: string }[],
  claimed: new Set<string>(),
  passes: [] as { planned: number; remaining: number }[],
  calls: [] as string[],
  lastQuery: {} as Record<string, unknown>,
  outbox: [] as { account_id: string; event: string; data: unknown }[],
  dispatched: [] as [string, string, unknown][],
}))

vi.mock('@/lib/webhooks/deliver', () => ({
  dispatchWebhookEvent: async (_db: unknown, account: string, event: string, data: unknown) => {
    h.dispatched.push([account, event, data])
  },
}))
vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({
    rpc: async (name: string) =>
      name === 'claim_webhook_outbox' ? { data: h.outbox, error: null } : { data: null, error: null },
    from: () => {
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => ((h.lastQuery[k] = v), q),
        lte: (k: string, v: unknown) => ((h.lastQuery[`lte:${k}`] = v), q),
        order: () => q,
        limit: async () => ({ data: h.due, error: null }),
      }
      return q
    },
  }),
}))
vi.mock('@/lib/automations/admin-client', () => ({ supabaseAdmin: () => ({}) }))
vi.mock('@/lib/automations/engine', () => ({}))
vi.mock('@/lib/flows/timeout', () => ({}))
vi.mock('@/lib/whatsapp/broadcast-core', () => ({
  deliverBroadcast: async (_db: unknown, plan: { broadcastId: string }) => {
    h.calls.push(`deliver:${plan.broadcastId}`)
  },
  finalizeBroadcastStatus: async (_db: unknown, id: string) => {
    h.calls.push(`finalize:${id}`)
  },
}))
vi.mock('@/lib/whatsapp/broadcast-resume', () => ({
  claimBroadcastDelivery: async (_db: unknown, _acc: string, id: string) => h.claimed.has(id),
  markBroadcastSending: async (_db: unknown, id: string) => {
    h.calls.push(`sending:${id}`)
  },
  planBroadcastResume: async (_db: unknown, _acc: string, id: string) => {
    const p = h.passes.shift() ?? { planned: 0, remaining: 0 }
    return {
      plan: { broadcastId: id, planned: Array.from({ length: p.planned }) },
      remaining: p.remaining,
      unsendable: 0,
    }
  },
  releaseBroadcastDelivery: async (_db: unknown, id: string) => {
    h.calls.push(`release:${id}`)
  },
}))

import { deliverQueuedWebhookEvents, sendDueScheduledBroadcasts } from './jobs'

describe('deliverQueuedWebhookEvents', () => {
  it('sends each claimed event and skips unknown event names', async () => {
    h.dispatched = []
    h.outbox = [
      { account_id: 'a1', event: 'contact.created', data: { contact_id: 'c1' } },
      { account_id: 'a1', event: 'not.an.event', data: {} },
    ]
    const result = await deliverQueuedWebhookEvents()
    expect(result).toEqual({ delivered: 1 })
    expect(h.dispatched).toEqual([['a1', 'contact.created', { contact_id: 'c1' }]])
  })
})

describe('sendDueScheduledBroadcasts', () => {
  beforeEach(() => {
    h.due = []
    h.claimed = new Set()
    h.passes = []
    h.calls = []
    h.lastQuery = {}
  })

  it('only looks at scheduled broadcasts that are due', async () => {
    const now = new Date('2026-12-01T09:00:00Z')
    await sendDueScheduledBroadcasts(now)
    expect(h.lastQuery.status).toBe('scheduled')
    expect(h.lastQuery['lte:scheduled_at']).toBe(now.toISOString())
  })

  it('sends every pass until nothing is left, then finalises and releases', async () => {
    h.due = [{ id: 'b1', account_id: 'a1' }]
    h.claimed.add('b1')
    h.passes = [
      { planned: 1000, remaining: 200 },
      { planned: 200, remaining: 0 },
    ]
    const r = await sendDueScheduledBroadcasts()
    expect(r).toEqual({ started: 1, failed: 0 })
    expect(h.calls).toEqual(['sending:b1', 'deliver:b1', 'deliver:b1', 'finalize:b1', 'release:b1'])
  })

  it('skips a broadcast another process already claimed', async () => {
    h.due = [{ id: 'b1', account_id: 'a1' }]
    const r = await sendDueScheduledBroadcasts()
    expect(r).toEqual({ started: 0, failed: 0 })
    expect(h.calls).toEqual([])
  })
})
