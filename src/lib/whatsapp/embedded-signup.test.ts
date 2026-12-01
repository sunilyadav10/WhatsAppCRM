import { afterEach, describe, expect, it, vi } from 'vitest'
import { embeddedSignupSettings, exchangeSignupCode } from './embedded-signup'

const ENV = { META_APP_ID: '1119568880945288', META_EMBEDDED_SIGNUP_CONFIG_ID: '555666777', META_APP_SECRET: 's1,s2' } as unknown as NodeJS.ProcessEnv

afterEach(() => vi.unstubAllGlobals())

describe('embeddedSignupSettings', () => {
  it('is off until the app id, config id and secret are all set', () => {
    expect(embeddedSignupSettings({} as NodeJS.ProcessEnv).enabled).toBe(false)
    expect(embeddedSignupSettings({ ...ENV, META_EMBEDDED_SIGNUP_CONFIG_ID: '' }).enabled).toBe(false)
    expect(embeddedSignupSettings({ ...ENV, META_APP_SECRET: '' }).enabled).toBe(false)
    expect(embeddedSignupSettings({ ...ENV, META_APP_ID: 'abc' }).enabled).toBe(false)
  })

  it('returns only public ids when on', () => {
    const s = embeddedSignupSettings(ENV)
    expect(s).toMatchObject({ enabled: true, appId: '1119568880945288', configId: '555666777' })
    expect(JSON.stringify(s)).not.toContain('s1')
  })
})

describe('exchangeSignupCode', () => {
  it('swaps the code using the first app secret', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ access_token: 'tok' }) })
    vi.stubGlobal('fetch', fetchMock)
    expect(await exchangeSignupCode('code-1', ENV)).toBe('tok')
    const url = new URL(String(fetchMock.mock.calls[0][0]))
    expect(url.pathname).toMatch(/\/oauth\/access_token$/)
    expect(url.searchParams.get('client_secret')).toBe('s1')
    expect(url.searchParams.get('code')).toBe('code-1')
  })

  it('throws when Meta refuses or the feature is off', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 400, json: async () => ({ error: { message: 'bad code' } }) }))
    await expect(exchangeSignupCode('x', ENV)).rejects.toThrow('bad code')
    await expect(exchangeSignupCode('x', {} as NodeJS.ProcessEnv)).rejects.toThrow()
  })
})
