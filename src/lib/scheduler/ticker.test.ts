import { describe, expect, it } from 'vitest'
import { internalSchedulerEnabled } from './ticker'

const base = { NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' }

describe('internalSchedulerEnabled', () => {
  it('runs on a normal Node server with service settings', () => {
    expect(internalSchedulerEnabled({ ...base } as unknown as NodeJS.ProcessEnv)).toBe(true)
  })
  it('stays off without the service role', () => {
    expect(internalSchedulerEnabled({ NEXT_PUBLIC_SUPABASE_URL: 'x' } as unknown as NodeJS.ProcessEnv)).toBe(false)
  })
  it('stays off on serverless hosts unless forced on', () => {
    expect(internalSchedulerEnabled({ ...base, VERCEL: '1' } as unknown as NodeJS.ProcessEnv)).toBe(false)
    expect(internalSchedulerEnabled({ ...base, VERCEL: '1', INTERNAL_SCHEDULER: 'on' } as unknown as NodeJS.ProcessEnv)).toBe(true)
  })
  it('stays off on Cloud Run (Firebase App Hosting) unless forced on', () => {
    expect(internalSchedulerEnabled({ ...base, K_SERVICE: 'stayline' } as unknown as NodeJS.ProcessEnv)).toBe(false)
    expect(internalSchedulerEnabled({ ...base, K_SERVICE: 'stayline', INTERNAL_SCHEDULER: 'on' } as unknown as NodeJS.ProcessEnv)).toBe(true)
  })
  it('can be switched off', () => {
    expect(internalSchedulerEnabled({ ...base, INTERNAL_SCHEDULER: 'off' } as unknown as NodeJS.ProcessEnv)).toBe(false)
  })
})
