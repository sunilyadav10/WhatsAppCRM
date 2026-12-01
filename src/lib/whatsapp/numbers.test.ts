import { describe, expect, it } from 'vitest'
import { cleanNumberLabel, loadSendingNumber } from './numbers'

type Row = Record<string, unknown>

/** Tiny fake: conversations and whatsapp_config rows, filtered by eq(). */
function fakeDb(conversations: Row[], numbers: Row[], calls: string[] = []) {
  return {
    from(table: string) {
      const rows = table === 'conversations' ? conversations : numbers
      const filters: [string, unknown][] = []
      const pick = () => rows.filter((r) => filters.every(([k, v]) => r[k] === v))
      const b = {
        select: () => b,
        eq: (k: string, v: unknown) => {
          filters.push([k, v])
          return b
        },
        maybeSingle: async () => {
          calls.push(`${table}:${filters.map(([k]) => k).join(',')}`)
          return { data: pick()[0] ?? null, error: null }
        },
        single: async () => {
          calls.push(`${table}:${filters.map(([k]) => k).join(',')}`)
          const found = pick()
          return found.length === 1
            ? { data: found[0], error: null }
            : { data: null, error: { message: 'not one row', code: 'PGRST116' } }
        },
      }
      return b
    },
  } as never
}

const MAIN = { id: 'n1', account_id: 'a1', is_primary: true, phone_number_id: '111' }
const SECOND = { id: 'n2', account_id: 'a1', is_primary: false, phone_number_id: '222' }
const OTHER_ACCOUNT = { id: 'n9', account_id: 'a2', is_primary: true, phone_number_id: '999' }

describe('loadSendingNumber', () => {
  it('uses the main number when the chat has none (single-number behaviour)', async () => {
    const db = fakeDb([{ id: 'c1', account_id: 'a1', whatsapp_config_id: null }], [MAIN, SECOND])
    const { data } = await loadSendingNumber(db, 'a1', { conversationId: 'c1' })
    expect(data).toEqual(MAIN)
  })

  it('uses the number the customer wrote to', async () => {
    const db = fakeDb([{ id: 'c1', account_id: 'a1', whatsapp_config_id: 'n2' }], [MAIN, SECOND])
    const { data } = await loadSendingNumber(db, 'a1', { conversationId: 'c1' })
    expect(data).toEqual(SECOND)
  })

  it('skips the conversation read when the caller passes the number', async () => {
    const calls: string[] = []
    const db = fakeDb([], [MAIN, SECOND], calls)
    const { data } = await loadSendingNumber(db, 'a1', { configId: 'n2' })
    expect(data).toEqual(SECOND)
    expect(calls.some((c) => c.startsWith('conversations'))).toBe(false)
  })

  it('never sends from another account\'s number', async () => {
    const db = fakeDb([], [MAIN, OTHER_ACCOUNT])
    const { data } = await loadSendingNumber(db, 'a1', { configId: 'n9' })
    expect(data).toEqual(MAIN)
  })

  it('falls back to the main number when the chat\'s number was removed', async () => {
    const db = fakeDb([{ id: 'c1', account_id: 'a1', whatsapp_config_id: 'gone' }], [MAIN])
    const { data } = await loadSendingNumber(db, 'a1', { conversationId: 'c1' })
    expect(data).toEqual(MAIN)
  })

  it('reports an error when the account has no number', async () => {
    const db = fakeDb([], [])
    const res = await loadSendingNumber(db, 'a1')
    expect(res.data).toBeNull()
    expect(res.error).not.toBeNull()
  })
})

describe('cleanNumberLabel', () => {
  it('trims, collapses spaces and caps the length', () => {
    expect(cleanNumberLabel('  Front   desk ')).toBe('Front desk')
    expect(cleanNumberLabel('')).toBeNull()
    expect(cleanNumberLabel(42)).toBeNull()
    expect(cleanNumberLabel('x'.repeat(80))).toHaveLength(60)
  })
})
