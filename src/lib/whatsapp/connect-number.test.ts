import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  verifyPhoneNumber: vi.fn(),
  listWabaPhoneNumbers: vi.fn(),
  registerPhoneNumber: vi.fn(),
  subscribeWabaToApp: vi.fn(),
}))
vi.mock('@/lib/whatsapp/meta-api', () => m)
vi.mock('@/lib/whatsapp/encryption', () => ({ encrypt: (s: string) => `enc:${s}` }))
vi.mock('@/lib/whatsapp/waba-pairing', () => ({
  isNumericMetaId: (v: unknown) => typeof v === 'string' && /^\d+$/.test(v),
  phoneNumberBelongsToWaba: (list: { id: string }[], id: string) => list.some((n) => n.id === id),
}))

import { connectNumber } from './connect-number'

const h = { claims: [] as { account_id: string }[], count: 0, inserts: [] as Record<string, unknown>[] }

function db() {
  return {
    from: () => {
      const b: Record<string, unknown> = {
        select: (_c: string, opts?: { head?: boolean }) => {
          if (opts?.head) return { eq: () => Promise.resolve({ count: h.count, error: null }) }
          return b
        },
        eq: () => Promise.resolve({ data: h.claims, error: null }),
        insert: (row: Record<string, unknown>) => {
          h.inserts.push(row)
          return {
            select: () => ({ single: () => Promise.resolve({ data: { id: 'new', ...row, access_token: undefined }, error: null }) }),
          }
        },
      }
      return b
    },
  } as never
}

const INPUT = { accountId: 'a1', userId: 'u1', phoneNumberId: '222', wabaId: '333', accessToken: 'tok' }

beforeEach(() => {
  h.claims = []
  h.count = 1
  h.inserts = []
  m.verifyPhoneNumber.mockReset().mockResolvedValue({ display_phone_number: '+91 90000 00000' })
  m.listWabaPhoneNumbers.mockReset().mockResolvedValue([{ id: '222' }])
  m.registerPhoneNumber.mockReset().mockResolvedValue(undefined)
  m.subscribeWabaToApp.mockReset().mockResolvedValue(undefined)
})

describe('connectNumber', () => {
  it('adds a second number as not-main, with the readable number and an encrypted token', async () => {
    const res = await connectNumber(db(), { ...INPUT, label: ' Front desk ' })
    expect(res.ok).toBe(true)
    expect(h.inserts[0]).toMatchObject({
      account_id: 'a1',
      phone_number_id: '222',
      is_primary: false,
      label: 'Front desk',
      display_phone: '+91 90000 00000',
      access_token: 'enc:tok',
    })
    expect(m.registerPhoneNumber).not.toHaveBeenCalled()
    expect(m.subscribeWabaToApp).toHaveBeenCalledTimes(1)
  })

  it('makes the first number of an account its main number and registers with a PIN', async () => {
    h.count = 0
    const res = await connectNumber(db(), { ...INPUT, pin: '123456' })
    expect(res).toMatchObject({ ok: true, registered: true })
    expect(h.inserts[0].is_primary).toBe(true)
  })

  it('refuses bad ids, a bad PIN and the limit before calling Meta', async () => {
    expect(await connectNumber(db(), { ...INPUT, phoneNumberId: '+91 9' })).toMatchObject({ reason: 'invalid_ids' })
    expect(await connectNumber(db(), { ...INPUT, pin: '12' })).toMatchObject({ reason: 'invalid_pin' })
    h.count = 10
    expect(await connectNumber(db(), INPUT)).toMatchObject({ reason: 'limit', status: 409 })
    expect(m.verifyPhoneNumber).not.toHaveBeenCalled()
  })

  it('refuses a number another workspace uses, or one already added', async () => {
    h.claims = [{ account_id: 'other' }]
    expect(await connectNumber(db(), INPUT)).toMatchObject({ reason: 'linked_elsewhere' })
    h.claims = [{ account_id: 'a1' }]
    expect(await connectNumber(db(), INPUT)).toMatchObject({ reason: 'already_added' })
    expect(h.inserts).toHaveLength(0)
  })

  it('refuses a number outside the WABA and saves nothing when Meta fails', async () => {
    m.listWabaPhoneNumbers.mockResolvedValue([{ id: '999' }])
    expect(await connectNumber(db(), INPUT)).toMatchObject({ reason: 'not_in_waba' })
    m.listWabaPhoneNumbers.mockResolvedValue([{ id: '222' }])
    m.subscribeWabaToApp.mockRejectedValue(new Error('no permission'))
    expect(await connectNumber(db(), INPUT)).toMatchObject({ ok: false, reason: 'meta' })
    expect(h.inserts).toHaveLength(0)
  })
})
