import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const purge = vi.hoisted(() => vi.fn(async () => ({}) as { error?: string }))
vi.mock('@/lib/scheduler/jobs', () => ({ purgeOldActivity: purge }))

import { GET } from './route'

const call = (secret?: string) =>
  GET(new Request('http://localhost/api/maintenance/cron', {
    headers: secret ? { 'x-cron-secret': secret } : {},
  }))

describe('GET /api/maintenance/cron', () => {
  beforeEach(() => {
    purge.mockClear()
    vi.stubEnv('AUTOMATION_CRON_SECRET', 'right-secret')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('is closed when no secret is configured', async () => {
    vi.stubEnv('AUTOMATION_CRON_SECRET', '')
    expect((await call('right-secret')).status).toBe(503)
    expect(purge).not.toHaveBeenCalled()
  })
  it('rejects a wrong or missing secret', async () => {
    expect((await call('wrong-secret')).status).toBe(401)
    expect((await call()).status).toBe(401)
    expect(purge).not.toHaveBeenCalled()
  })
  it('purges old activity with the right secret', async () => {
    const res = await call('right-secret')
    expect(res.status).toBe(200)
    expect(purge).toHaveBeenCalledOnce()
  })
  it('reports a purge failure', async () => {
    purge.mockResolvedValueOnce({ error: 'boom' })
    expect((await call('right-secret')).status).toBe(500)
  })
})
