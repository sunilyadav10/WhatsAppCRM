import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const afterMock = vi.hoisted(() => vi.fn())
vi.mock('next/server', () => ({ after: afterMock }))

import { runAfterResponse, shouldRunInline } from './after-response'

describe('shouldRunInline', () => {
  it('runs inline on Cloud Run (K_SERVICE set)', () => {
    expect(shouldRunInline({ K_SERVICE: 'stayline' })).toBe(true)
  })

  it('defers everywhere else', () => {
    expect(shouldRunInline({})).toBe(false)
  })

  it('honours AFTER_RESPONSE_MODE overrides', () => {
    expect(shouldRunInline({ K_SERVICE: 'stayline', AFTER_RESPONSE_MODE: 'defer' })).toBe(false)
    expect(shouldRunInline({ AFTER_RESPONSE_MODE: 'inline' })).toBe(true)
    expect(shouldRunInline({ AFTER_RESPONSE_MODE: ' Inline ' })).toBe(true)
  })
})

describe('runAfterResponse', () => {
  beforeEach(() => {
    afterMock.mockReset()
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('hands the task to after() off Cloud Run', async () => {
    vi.stubEnv('K_SERVICE', '')
    vi.stubEnv('AFTER_RESPONSE_MODE', '')
    const task = vi.fn()
    await runAfterResponse(task)
    expect(afterMock).toHaveBeenCalledWith(task)
    expect(task).not.toHaveBeenCalled()
  })

  it('awaits the task inline on Cloud Run', async () => {
    vi.stubEnv('K_SERVICE', 'stayline')
    let finished = false
    await runAfterResponse(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      finished = true
    })
    expect(finished).toBe(true)
    expect(afterMock).not.toHaveBeenCalled()
  })

  it('logs and swallows inline errors', async () => {
    vi.stubEnv('K_SERVICE', 'stayline')
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(
      runAfterResponse(async () => {
        throw new Error('boom')
      }),
    ).resolves.toBeUndefined()
    expect(log).toHaveBeenCalled()
  })
})
