import { describe, expect, it } from 'vitest'
import { DEFAULT_META_API_VERSION, resolveMetaApiVersion } from './graph-version'

describe('resolveMetaApiVersion', () => {
  it('defaults to the pinned version', () => {
    expect(resolveMetaApiVersion(undefined)).toBe(DEFAULT_META_API_VERSION)
    expect(resolveMetaApiVersion('')).toBe(DEFAULT_META_API_VERSION)
  })

  it('accepts a well-formed override', () => {
    expect(resolveMetaApiVersion(' v27.0 ')).toBe('v27.0')
  })

  it('ignores anything that could change the address', () => {
    expect(resolveMetaApiVersion('v27.0/../evil')).toBe(DEFAULT_META_API_VERSION)
    expect(resolveMetaApiVersion('27.0')).toBe(DEFAULT_META_API_VERSION)
  })
})
