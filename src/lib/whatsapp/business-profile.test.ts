import { describe, expect, it } from 'vitest'
import { validateProfileUpdate } from './business-profile'

describe('validateProfileUpdate', () => {
  it('trims text and keeps only the fields sent', () => {
    const result = validateProfileUpdate({ about: '  Open daily  ', vertical: 'HOTEL' })
    expect(result).toEqual({ ok: true, update: { about: 'Open daily', vertical: 'HOTEL' } })
  })

  it('allows clearing a field with an empty string', () => {
    expect(validateProfileUpdate({ address: '' })).toEqual({ ok: true, update: { address: '' } })
  })

  it('rejects an about line over 139 characters', () => {
    expect(validateProfileUpdate({ about: 'a'.repeat(140) })).toEqual({
      ok: false,
      field: 'about',
      error: 'tooLong',
    })
  })

  it('rejects a malformed email', () => {
    expect(validateProfileUpdate({ email: 'front desk' })).toMatchObject({ ok: false, field: 'email' })
  })

  it('drops empty websites and caps the list at two', () => {
    expect(validateProfileUpdate({ websites: ['https://a.com', ' '] })).toEqual({
      ok: true,
      update: { websites: ['https://a.com'] },
    })
    expect(
      validateProfileUpdate({ websites: ['https://a.com', 'https://b.com', 'https://c.com'] }),
    ).toMatchObject({ ok: false, error: 'tooManyWebsites' })
  })

  it('rejects a website that is not a web address', () => {
    expect(validateProfileUpdate({ websites: ['javascript:alert(1)'] })).toMatchObject({
      ok: false,
      error: 'invalidWebsite',
    })
  })

  it('rejects an unknown category', () => {
    expect(validateProfileUpdate({ vertical: 'CASINO' })).toMatchObject({
      ok: false,
      error: 'invalidCategory',
    })
  })
})
