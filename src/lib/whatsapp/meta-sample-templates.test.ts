import { describe, expect, it } from 'vitest'
import { isMetaSampleTemplate } from './meta-sample-templates'

describe('isMetaSampleTemplate', () => {
  it('matches the samples Meta adds to new accounts', () => {
    expect(isMetaSampleTemplate('hello_world')).toBe(true)
    expect(isMetaSampleTemplate('jaspers_market_plain_text_v1')).toBe(true)
    expect(isMetaSampleTemplate('sample_shipping_confirmation')).toBe(true)
  })

  it('leaves the business own templates alone', () => {
    expect(isMetaSampleTemplate('order_confirmation')).toBe(false)
    expect(isMetaSampleTemplate('hello_world_promo')).toBe(false)
    expect(isMetaSampleTemplate('welcome_new_customer')).toBe(false)
  })
})
