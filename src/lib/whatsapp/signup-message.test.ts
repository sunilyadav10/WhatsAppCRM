import { describe, expect, it } from 'vitest'
import { readSignupMessage } from './signup-message'

const finish = JSON.stringify({
  type: 'WA_EMBEDDED_SIGNUP',
  event: 'FINISH',
  data: { phone_number_id: '123456', waba_id: '987654' },
})

describe('readSignupMessage', () => {
  it('reads the picked number from a facebook.com message', () => {
    expect(readSignupMessage('https://www.facebook.com', finish)).toEqual({ phoneNumberId: '123456', wabaId: '987654' })
    expect(readSignupMessage('https://web.facebook.com', JSON.parse(finish))).toEqual({
      phoneNumberId: '123456',
      wabaId: '987654',
    })
  })

  it('ignores other origins, including look-alikes', () => {
    expect(readSignupMessage('https://evil.example', finish)).toBeNull()
    expect(readSignupMessage('https://facebook.com.evil.example', finish)).toBeNull()
    expect(readSignupMessage('https://notfacebook.com', finish)).toBeNull()
  })

  it('recognises a cancel and ignores unrelated or malformed messages', () => {
    expect(readSignupMessage('https://www.facebook.com', JSON.stringify({ type: 'WA_EMBEDDED_SIGNUP', event: 'CANCEL' }))).toBe('cancel')
    expect(readSignupMessage('https://www.facebook.com', '{bad json')).toBeNull()
    expect(readSignupMessage('https://www.facebook.com', JSON.stringify({ type: 'OTHER' }))).toBeNull()
    expect(
      readSignupMessage(
        'https://www.facebook.com',
        JSON.stringify({ type: 'WA_EMBEDDED_SIGNUP', event: 'FINISH', data: { phone_number_id: '12a', waba_id: '1' } }),
      ),
    ).toBeNull()
  })
})
