// ============================================================
// More than one WhatsApp number per account.
//
// Every account has one main number (whatsapp_config.is_primary) and
// may add more. A conversation remembers the number the customer last
// wrote to (conversations.whatsapp_config_id); replies, reactions,
// forms, automations and the AI assistant send from that number. When
// the conversation has none, or that number was removed, the main
// number is used, which is exactly the single-number behaviour.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js'

/** Most numbers one account may connect. */
export const MAX_NUMBERS = 10

/** Columns safe to show in Settings (never the tokens). */
export const NUMBER_PUBLIC_COLUMNS =
  'id, phone_number_id, display_phone, waba_id, label, is_primary, status, registered_at, connected_at, last_inbound_at, created_at'

export interface PublicNumber {
  id: string
  phone_number_id: string
  display_phone: string | null
  waba_id: string | null
  label: string | null
  is_primary: boolean
  status: string | null
  registered_at: string | null
  connected_at: string | null
  last_inbound_at: string | null
  created_at: string | null
}

/** Trim a label; empty becomes null, anything over 60 characters is cut. */
export function cleanNumberLabel(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const v = value.replace(/\s+/g, ' ').trim()
  return v ? v.slice(0, 60) : null
}

type Db = Pick<SupabaseClient, 'from'>

interface QueryResult<T> {
  data: T | null
  error: { message: string; code?: string } | null
}

/**
 * The number to send from for a conversation. Pass `configId` when the
 * caller already has the conversation row, or `conversationId` to look
 * it up. Falls back to the account's main number. Returns the same
 * `{ data, error }` shape as a Supabase `.single()` read so callers can
 * keep their existing error handling.
 */
export async function loadSendingNumber<T = Record<string, unknown>>(
  db: Db,
  accountId: string,
  opts: { configId?: string | null; conversationId?: string | null } = {},
  columns = '*',
): Promise<QueryResult<T>> {
  let configId = opts.configId ?? null
  if (!configId && opts.conversationId) {
    try {
      const { data } = await db
        .from('conversations')
        .select('whatsapp_config_id')
        .eq('id', opts.conversationId)
        .eq('account_id', accountId)
        .maybeSingle()
      const id = (data as { whatsapp_config_id?: unknown } | null)?.whatsapp_config_id
      configId = typeof id === 'string' ? id : null
    } catch {
      configId = null
    }
  }
  if (configId) {
    try {
      const { data } = await db
        .from('whatsapp_config')
        .select(columns)
        .eq('id', configId)
        .eq('account_id', accountId)
        .maybeSingle()
      if (data) return { data: data as T, error: null }
    } catch {
      // fall through to the main number
    }
  }
  return loadPrimaryNumber<T>(db, accountId, columns)
}

/** The account's main number, as a `.single()` read. */
export async function loadPrimaryNumber<T = Record<string, unknown>>(
  db: Db,
  accountId: string,
  columns = '*',
): Promise<QueryResult<T>> {
  const res = await db
    .from('whatsapp_config')
    .select(columns)
    .eq('account_id', accountId)
    .eq('is_primary', true)
    .single()
  return res as unknown as QueryResult<T>
}
