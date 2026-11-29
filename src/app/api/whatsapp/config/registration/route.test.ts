import { beforeEach, describe, expect, it, vi } from 'vitest'

let callerRole = 'admin'
let storedConfig: Record<string, unknown> | null = null
const configUpdates: Record<string, unknown>[] = []

function makeSupabaseMock() {
  function builder(table: string) {
    const result = () => {
      switch (table) {
        case 'profiles':
          return { data: { account_id: 'acct-1', account_role: callerRole }, error: null }
        case 'accounts':
          return { data: { id: 'acct-1', name: 'Acme' }, error: null }
        case 'whatsapp_config':
          return { data: storedConfig, error: null }
        default:
          return { data: null, error: null }
      }
    }
    const b: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'neq']) b[m] = vi.fn(() => b)
    b.update = vi.fn((patch: Record<string, unknown>) => {
      if (table === 'whatsapp_config') configUpdates.push(patch)
      return b
    })
    b.single = vi.fn(async () => result())
    b.maybeSingle = vi.fn(async () => result())
    b.then = (resolve: (v: unknown) => unknown) => resolve({ data: null, error: null })
    return b
  }
  return {
    auth: { getUser: vi.fn(async () => ({ data: { user: { id: 'user-1' } }, error: null })) },
    from: vi.fn((table: string) => builder(table)),
  }
}

const supabaseMock = makeSupabaseMock()
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => supabaseMock) }))
vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: vi.fn(() => 'plaintext-token') }))

const DISCONNECTED = {
  id: '111',
  display_phone_number: '+91 91510 50709',
  status: 'DISCONNECTED',
  platform_type: 'ON_PREMISE',
  code_verification_status: 'NOT_VERIFIED',
  messaging_account_id: '999',
}

const meta = vi.hoisted(() => ({
  getPhoneNumberRegistration: vi.fn(),
  registerPhoneNumber: vi.fn(async () => ({ success: true })),
  requestVerificationCode: vi.fn(async () => undefined),
  verifyCode: vi.fn(async () => undefined),
  subscribeWabaToApp: vi.fn(async () => undefined),
}))
vi.mock('@/lib/whatsapp/meta-api', () => meta)

import { GET, POST, registrationStage } from './route'
import { __resetRateLimitForTests } from '@/lib/rate-limit'

function post(body: Record<string, unknown>) {
  return POST(
    new Request('http://localhost/api/whatsapp/config/registration', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )
}

beforeEach(() => {
  __resetRateLimitForTests()
  callerRole = 'admin'
  storedConfig = { id: 'cfg-1', phone_number_id: '111', waba_id: '1757209551655636', access_token: 'enc' }
  configUpdates.length = 0
  vi.clearAllMocks()
  meta.getPhoneNumberRegistration.mockResolvedValue(DISCONNECTED)
})

describe('registrationStage', () => {
  it('maps Meta fields to the next step', () => {
    expect(registrationStage({ status: 'CONNECTED', platform_type: 'CLOUD_API' })).toBe('live')
    expect(registrationStage({ status: 'DISCONNECTED', code_verification_status: 'NOT_VERIFIED' })).toBe('verify')
    expect(registrationStage({ status: 'DISCONNECTED', code_verification_status: 'EXPIRED' })).toBe('verify')
    expect(registrationStage({ status: 'DISCONNECTED', code_verification_status: 'VERIFIED' })).toBe('register')
    expect(registrationStage({ status: 'PENDING' })).toBe('register')
  })
})

describe('GET /api/whatsapp/config/registration', () => {
  it('returns Meta live state with the next stage', async () => {
    const res = await GET()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.registration.stage).toBe('verify')
    expect(body.registration.messaging_account_id).toBe('999')
    expect(body.registration.saved_account_id).toBe('1757209551655636')
  })

  it('is admin-only', async () => {
    callerRole = 'agent'
    const res = await GET()
    expect(res.status).toBe(403)
    expect(meta.getPhoneNumberRegistration).not.toHaveBeenCalled()
  })

  it('404s without a saved config', async () => {
    storedConfig = null
    expect((await GET()).status).toBe(404)
  })
})

describe('POST /api/whatsapp/config/registration', () => {
  it('requests an SMS code by default', async () => {
    const res = await post({ action: 'request_code' })
    expect(res.status).toBe(200)
    expect(meta.requestVerificationCode).toHaveBeenCalledWith(
      expect.objectContaining({ phoneNumberId: '111', method: 'SMS', language: 'en_US' }),
    )
  })

  it('requests a voice code when asked', async () => {
    await post({ action: 'request_code', method: 'VOICE' })
    expect(meta.requestVerificationCode).toHaveBeenCalledWith(expect.objectContaining({ method: 'VOICE' }))
  })

  it('rejects a malformed verification code without calling Meta', async () => {
    const res = await post({ action: 'verify_code', code: '12a4' })
    expect(res.status).toBe(400)
    expect(meta.verifyCode).not.toHaveBeenCalled()
  })

  it('explains a code Meta rejects', async () => {
    meta.verifyCode.mockRejectedValueOnce(
      Object.assign(new Error('Code mismatch'), { code: 136024, httpStatus: 400, fbtraceId: 'x' }),
    )
    const res = await post({ action: 'verify_code', code: '123456' })
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.field).toBe('verification_code')
  })

  it('registers, subscribes the owning Messaging Account and corrects the saved ID', async () => {
    meta.getPhoneNumberRegistration.mockResolvedValue({
      ...DISCONNECTED,
      status: 'CONNECTED',
      platform_type: 'CLOUD_API',
    })
    const res = await post({ action: 'register', pin: '654321' })
    expect(res.status).toBe(200)
    expect(meta.registerPhoneNumber).toHaveBeenCalledWith(
      expect.objectContaining({ phoneNumberId: '111', pin: '654321' }),
    )
    expect(meta.subscribeWabaToApp).toHaveBeenCalledWith(expect.objectContaining({ wabaId: '999' }))
    const patch = configUpdates.at(-1)!
    expect(patch.waba_id).toBe('999')
    expect(patch.registered_at).toEqual(expect.any(String))
    expect(patch.last_registration_error).toBeNull()
    const body = await res.json()
    expect(body.registration.stage).toBe('live')
  })

  it('stores the reason when /register fails', async () => {
    meta.registerPhoneNumber.mockRejectedValueOnce(
      Object.assign(new Error('Two step verification PIN Mismatch'), { code: 133005, httpStatus: 400, fbtraceId: 'x' }),
    )
    const res = await post({ action: 'register', pin: '000000' })
    expect(res.status).toBe(400)
    expect(configUpdates.at(-1)!.last_registration_error).toMatch(/PIN/)
    expect(meta.subscribeWabaToApp).not.toHaveBeenCalled()
  })

  it('rejects a PIN that is not 6 digits', async () => {
    const res = await post({ action: 'register', pin: '12' })
    expect(res.status).toBe(400)
    expect(meta.registerPhoneNumber).not.toHaveBeenCalled()
  })

  it('rejects unknown actions', async () => {
    expect((await post({ action: 'nope' })).status).toBe(400)
  })
})
