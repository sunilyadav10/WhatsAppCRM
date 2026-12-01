import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  count: 0,
  inserts: [] as Record<string, unknown>[],
  updates: [] as Record<string, unknown>[],
  row: { id: 'e1', url: 'https://hooks.zapier.com/x', events: ['message.received'], is_active: true } as
    | Record<string, unknown>
    | null,
  deleted: [{ id: 'e1' }] as { id: string }[],
  test: { ok: true, status: 200 } as Record<string, unknown>,
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: vi.fn(async () => ({
    accountId: 'acc-1',
    userId: 'user-1',
    supabase: {
      from: () => {
        let op = 'select'
        const b: Record<string, unknown> = {
          select: (_c?: string, opts?: { head?: boolean }) => {
            if (opts?.head) return { eq: () => Promise.resolve({ count: h.count, error: null }) }
            return b
          },
          eq: () => b,
          order: () => Promise.resolve({ data: h.row ? [h.row] : [], error: null }),
          insert: (row: Record<string, unknown>) => {
            h.inserts.push(row)
            return b
          },
          update: (p: Record<string, unknown>) => {
            op = 'update'
            h.updates.push(p)
            return b
          },
          delete: () => {
            op = 'delete'
            return b
          },
          single: () => Promise.resolve({ data: h.row, error: null }),
          maybeSingle: () => Promise.resolve({ data: op === 'update' ? h.row : null, error: null }),
          then: (resolve: (v: unknown) => void) => resolve({ data: op === 'delete' ? h.deleted : null, error: null }),
        }
        return b
      },
    },
  })),
  toErrorResponse: vi.fn(() => Response.json({ error: 'auth' }, { status: 403 })),
}))
vi.mock('@/lib/whatsapp/encryption', () => ({ encrypt: (s: string) => `enc:${s}`, decrypt: (s: string) => s }))
vi.mock('@/lib/webhooks/deliver', () => ({ sendTestDelivery: vi.fn(async () => h.test) }))

import { GET, POST } from './route'
import { DELETE, PATCH } from './[id]/route'
import { POST as TEST } from './[id]/test/route'

const ID = '3f2b8c1e-9a4d-4e2f-b6a1-0c9d8e7f6a5b'
const params = (id = ID) => ({ params: Promise.resolve({ id }) })
const json = (body: unknown, method = 'POST') =>
  new Request('http://localhost/api/integrations/webhooks', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

beforeEach(() => {
  h.count = 0
  h.inserts = []
  h.updates = []
  h.row = { id: 'e1', url: 'https://hooks.zapier.com/x', events: ['message.received'], is_active: true }
  h.deleted = [{ id: 'e1' }]
  h.test = { ok: true, status: 200 }
})

describe('/api/integrations/webhooks', () => {
  it('GET lists endpoints without the secret', async () => {
    const res = await GET()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.endpoints).toHaveLength(1)
    expect(JSON.stringify(body)).not.toContain('secret')
  })

  it('POST rejects a non-https URL', async () => {
    const res = await POST(json({ url: 'http://example.com', events: ['message.received'] }))
    expect(res.status).toBe(400)
    expect(h.inserts).toHaveLength(0)
  })

  it('POST rejects unknown or empty events', async () => {
    expect((await POST(json({ url: 'https://example.com', events: [] }))).status).toBe(400)
    expect((await POST(json({ url: 'https://example.com', events: ['nope'] }))).status).toBe(400)
    expect(h.inserts).toHaveLength(0)
  })

  it('POST stops at the endpoint limit', async () => {
    h.count = 20
    const res = await POST(json({ url: 'https://example.com', events: ['contact.created'] }))
    expect(res.status).toBe(409)
  })

  it('POST stores an encrypted secret and returns the plain one once', async () => {
    const res = await POST(json({ url: 'https://example.com/hook', events: ['form.submitted', 'csat.answered'] }))
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(typeof body.secret).toBe('string')
    expect(h.inserts[0].secret).toBe(`enc:${body.secret}`)
    expect(h.inserts[0].events).toEqual(['form.submitted', 'csat.answered'])
    expect(h.inserts[0].account_id).toBe('acc-1')
  })

  it('PATCH turning on clears the failure streak', async () => {
    const res = await PATCH(json({ is_active: true }, 'PATCH'), params())
    expect(res.status).toBe(200)
    expect(h.updates[0]).toEqual({ is_active: true, failure_count: 0 })
  })

  it('PATCH pausing keeps the failure count', async () => {
    await PATCH(json({ is_active: false }, 'PATCH'), params())
    expect(h.updates[0]).toEqual({ is_active: false })
  })

  it('PATCH rejects an empty change and a bad id', async () => {
    expect((await PATCH(json({}, 'PATCH'), params())).status).toBe(400)
    expect((await PATCH(json({ is_active: true }, 'PATCH'), params('nope'))).status).toBe(404)
  })

  it('PATCH returns 404 when the endpoint is not in the account', async () => {
    h.row = null
    expect((await PATCH(json({ is_active: true }, 'PATCH'), params())).status).toBe(404)
  })

  it('DELETE removes or returns 404', async () => {
    expect((await DELETE(json({}, 'DELETE'), params())).status).toBe(200)
    h.deleted = []
    expect((await DELETE(json({}, 'DELETE'), params())).status).toBe(404)
  })

  it('test send maps results to statuses', async () => {
    expect((await TEST(json({}), params())).status).toBe(200)
    h.test = { ok: false, reason: 'blocked_url' }
    expect((await TEST(json({}), params())).status).toBe(400)
    h.test = { ok: false, reason: 'not_found' }
    expect((await TEST(json({}), params())).status).toBe(404)
    h.test = { ok: false, reason: 'failed', status: 500 }
    expect((await TEST(json({}), params())).status).toBe(502)
  })
})
