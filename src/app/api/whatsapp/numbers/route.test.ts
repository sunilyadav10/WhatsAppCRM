import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  role: 'admin',
  row: { id: 'n2', is_primary: false } as Record<string, unknown> | null,
  updates: [] as Record<string, unknown>[],
  deletes: 0,
  rpcs: [] as unknown[],
  connect: { ok: true, number: { id: 'n3' }, registered: false } as Record<string, unknown>,
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: vi.fn(async (min: string) => {
    if (min === 'admin' && h.role !== 'admin') throw new Error('forbidden')
    return {
      accountId: 'a1',
      userId: 'u1',
      supabase: {
        rpc: (name: string, args: unknown) => {
          h.rpcs.push([name, args])
          return Promise.resolve({ error: null })
        },
        from: () => {
          let op = 'select'
          const b: Record<string, unknown> = {
            select: () => b,
            eq: () => b,
            order: () => b,
            update: (p: Record<string, unknown>) => {
              op = 'update'
              h.updates.push(p)
              return b
            },
            delete: () => {
              op = 'delete'
              h.deletes += 1
              return b
            },
            maybeSingle: () => Promise.resolve({ data: h.row, error: null }),
            then: (resolve: (v: unknown) => void) =>
              resolve({ data: op === 'select' ? [{ id: 'n1', display_phone: '+1', phone_number_id: '1' }] : null, error: null }),
          }
          return b
        },
      },
    }
  }),
  toErrorResponse: vi.fn(() => Response.json({ error: 'auth' }, { status: 403 })),
}))
vi.mock('@/lib/automations/admin-client', () => ({ supabaseAdmin: () => ({}) }))
vi.mock('@/lib/whatsapp/connect-number', () => ({ connectNumber: vi.fn(async () => h.connect) }))

import { GET, POST } from './route'
import { DELETE, PATCH } from './[id]/route'

const ID = '3f2b8c1e-9a4d-4e2f-b6a1-0c9d8e7f6a5b'
const params = (id = ID) => ({ params: Promise.resolve({ id }) })
const req = (body: unknown, method = 'POST') =>
  new Request('http://localhost/api/whatsapp/numbers', { method, body: JSON.stringify(body) })

beforeEach(() => {
  h.role = 'admin'
  h.row = { id: 'n2', is_primary: false }
  h.updates = []
  h.deletes = 0
  h.rpcs = []
  h.connect = { ok: true, number: { id: 'n3' }, registered: false }
})

describe('/api/whatsapp/numbers', () => {
  it('lists numbers for any member', async () => {
    h.role = 'viewer'
    const res = await GET()
    expect(res.status).toBe(200)
    expect((await res.json()).numbers).toHaveLength(1)
  })

  it('adds a number for an admin and refuses others', async () => {
    expect((await POST(req({ phone_number_id: '2', waba_id: '3', access_token: 't' }))).status).toBe(201)
    h.role = 'agent'
    expect((await POST(req({}))).status).toBe(403)
  })

  it('passes a failed connect through with its status', async () => {
    h.connect = { ok: false, status: 409, reason: 'linked_elsewhere' }
    const res = await POST(req({ phone_number_id: '2', waba_id: '3', access_token: 't' }))
    expect(res.status).toBe(409)
    expect((await res.json()).reason).toBe('linked_elsewhere')
  })

  it('renames and switches the main number in one step', async () => {
    expect((await PATCH(req({ label: 'Front desk' }, 'PATCH'), params())).status).toBe(200)
    expect(h.updates[0].label).toBe('Front desk')
    expect((await PATCH(req({ make_primary: true }, 'PATCH'), params())).status).toBe(200)
    expect(h.rpcs).toEqual([['make_primary_whatsapp_number', { p_id: ID }]])
  })

  it('PATCH refuses an empty change, a bad id and a number outside the account', async () => {
    expect((await PATCH(req({}, 'PATCH'), params())).status).toBe(400)
    expect((await PATCH(req({ label: 'x' }, 'PATCH'), params('nope'))).status).toBe(404)
    h.row = null
    expect((await PATCH(req({ label: 'x' }, 'PATCH'), params())).status).toBe(404)
  })

  it('removes an extra number but never the main one', async () => {
    expect((await DELETE(req({}, 'DELETE'), params())).status).toBe(200)
    expect(h.deletes).toBe(1)
    h.row = { id: 'n1', is_primary: true }
    expect((await DELETE(req({}, 'DELETE'), params())).status).toBe(409)
    expect(h.deletes).toBe(1)
  })
})
