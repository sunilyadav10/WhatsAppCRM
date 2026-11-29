import { beforeEach, describe, expect, it, vi } from 'vitest'

let storedConfig: Record<string, unknown> | null = null
let role: 'admin' | 'agent' = 'admin'
const getBusinessProfile = vi.fn()
const updateBusinessProfile = vi.fn()

vi.mock('@/lib/auth/account', async () => {
  const actual = await vi.importActual<typeof import('@/lib/auth/account')>('@/lib/auth/account')
  const ctx = () => ({
    userId: 'user-1',
    accountId: 'acct-1',
    role,
    supabase: {
      from: () => {
        const b: Record<string, unknown> = {}
        b.select = () => b
        b.eq = () => b
        b.maybeSingle = async () => ({ data: storedConfig, error: null })
        return b
      },
    },
  })
  return {
    ...actual,
    getCurrentAccount: vi.fn(async () => ctx()),
    requireRole: vi.fn(async () => {
      if (role !== 'admin') throw new actual.ForbiddenError('admin only')
      return ctx()
    }),
  }
})

vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: (v: string) => `plain:${v}` }))
vi.mock('@/lib/whatsapp/meta-api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/whatsapp/meta-api')>('@/lib/whatsapp/meta-api')
  return {
    ...actual,
    getBusinessProfile: (a: unknown) => getBusinessProfile(a),
    updateBusinessProfile: (a: unknown) => updateBusinessProfile(a),
  }
})

import { GET, PATCH } from './route'

const PROFILE = {
  about: 'Open daily',
  description: '',
  address: '',
  email: '',
  websites: [],
  vertical: 'HOTEL',
  profilePictureUrl: null,
}

function patch(body: unknown) {
  return PATCH(new Request('http://x/api/whatsapp/business-profile', {
    method: 'PATCH',
    body: JSON.stringify(body),
  }))
}

beforeEach(() => {
  storedConfig = { phone_number_id: 'pn-1', access_token: 'enc', status: 'connected' }
  role = 'admin'
  getBusinessProfile.mockReset().mockResolvedValue(PROFILE)
  updateBusinessProfile.mockReset().mockResolvedValue(undefined)
})

describe('/api/whatsapp/business-profile', () => {
  it('reports disconnected without calling Meta', async () => {
    storedConfig = null
    const res = await GET()
    expect(await res.json()).toEqual({ state: 'disconnected' })
    expect(getBusinessProfile).not.toHaveBeenCalled()
  })

  it('returns the profile for a connected number', async () => {
    const res = await GET()
    expect(getBusinessProfile).toHaveBeenCalledWith({ phoneNumberId: 'pn-1', accessToken: 'plain:enc' })
    expect(await res.json()).toEqual({ state: 'connected', profile: PROFILE })
  })

  it('sends a valid change to Meta and returns the fresh profile', async () => {
    const res = await patch({ about: ' Open daily ', vertical: 'HOTEL' })
    expect(res.status).toBe(200)
    expect(updateBusinessProfile).toHaveBeenCalledWith({
      phoneNumberId: 'pn-1',
      accessToken: 'plain:enc',
      update: { about: 'Open daily', vertical: 'HOTEL' },
    })
  })

  it('names the field when a change breaks Meta rules', async () => {
    const res = await patch({ about: 'x'.repeat(200) })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ field: 'about', error: 'tooLong' })
    expect(updateBusinessProfile).not.toHaveBeenCalled()
  })

  it('refuses edits from non-admins', async () => {
    role = 'agent'
    const res = await patch({ about: 'Hi' })
    expect(res.status).toBe(403)
    expect(updateBusinessProfile).not.toHaveBeenCalled()
  })

  it('passes Meta errors back as a readable message', async () => {
    updateBusinessProfile.mockRejectedValue(new Error('(#100) Invalid parameter'))
    const res = await patch({ about: 'Hi' })
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: 'meta', message: '(#100) Invalid parameter' })
  })
})
