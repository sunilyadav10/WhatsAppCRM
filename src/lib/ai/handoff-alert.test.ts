import { describe, it, expect } from 'vitest'
import { holdingLine } from './handoff-alert'

describe('holdingLine', () => {
  it('answers in the language the customer writes in', () => {
    expect(holdingLine([{ role: 'user', content: 'नमस्ते, मुझे कमरा चाहिए' }])).toContain('धन्यवाद')
    expect(holdingLine([{ role: 'user', content: 'hola, necesito una habitación por favor' }])).toContain('Gracias')
  })

  it('falls back to English when the language is unclear', () => {
    expect(holdingLine([{ role: 'user', content: '12345' }])).toContain('passing this to a colleague')
  })

  it('prefers the message the business wrote', () => {
    expect(holdingLine([{ role: 'user', content: 'hi' }], '  We will call you back.  ')).toBe('We will call you back.')
  })
})
