// ============================================================
// Connect one more WhatsApp number to an account.
//
// Used by Settings > WhatsApp > Numbers ("Add a number", typed IDs) and
// by one-click connection (Embedded Signup), which hands us the same IDs
// plus a token from Meta. Same checks as the main number's save:
// the number is real, it sits under the WABA given, it is not used by
// another account, it is registered when a PIN is given, and the WABA
// is subscribed to this app so messages arrive.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js'

import {
  listWabaPhoneNumbers,
  registerPhoneNumber,
  subscribeWabaToApp,
  verifyPhoneNumber,
} from '@/lib/whatsapp/meta-api'
import { explainMetaError, type MetaConnectStep } from '@/lib/whatsapp/meta-error-explain'
import { isNumericMetaId, phoneNumberBelongsToWaba } from '@/lib/whatsapp/waba-pairing'
import { encrypt } from '@/lib/whatsapp/encryption'
import { MAX_NUMBERS, NUMBER_PUBLIC_COLUMNS, cleanNumberLabel, type PublicNumber } from '@/lib/whatsapp/numbers'

export interface ConnectNumberInput {
  accountId: string
  userId: string
  phoneNumberId: string
  wabaId: string
  accessToken: string
  pin?: string | null
  label?: string | null
}

export type ConnectNumberResult =
  | { ok: true; number: PublicNumber; registered: boolean }
  | {
      ok: false
      status: number
      reason:
        | 'invalid_ids'
        | 'invalid_pin'
        | 'limit'
        | 'already_added'
        | 'linked_elsewhere'
        | 'not_in_waba'
        | 'meta'
        | 'save_failed'
      message?: string
    }

function metaFail(err: unknown, step: MetaConnectStep, ctx: { phoneNumberId: string; wabaId: string }) {
  const explained = explainMetaError(err, step, ctx)
  console.error(`[connect-number] Meta ${step} failed:`, explained.metaMessage)
  return { ok: false as const, status: 400, reason: 'meta' as const, message: explained.summary }
}

/**
 * Validate with Meta and save the number. `db` must be the service-role
 * client (the claim check looks across accounts); the caller has already
 * checked the user is an admin of `accountId`.
 */
export async function connectNumber(db: SupabaseClient, input: ConnectNumberInput): Promise<ConnectNumberResult> {
  const { accountId, userId, phoneNumberId, wabaId, accessToken } = input
  if (!isNumericMetaId(phoneNumberId) || !isNumericMetaId(wabaId) || !accessToken) {
    return { ok: false, status: 400, reason: 'invalid_ids' }
  }
  const pin = input.pin ? String(input.pin) : ''
  if (pin && !/^\d{6}$/.test(pin)) return { ok: false, status: 400, reason: 'invalid_pin' }

  const { data: claims, error: claimError } = await db
    .from('whatsapp_config')
    .select('account_id')
    .eq('phone_number_id', phoneNumberId)
  if (claimError) return { ok: false, status: 500, reason: 'save_failed' }
  const claimRows = (claims ?? []) as { account_id: string }[]
  if (claimRows.some((r) => r.account_id !== accountId)) {
    return { ok: false, status: 409, reason: 'linked_elsewhere' }
  }
  if (claimRows.length > 0) return { ok: false, status: 409, reason: 'already_added' }

  const { count } = await db
    .from('whatsapp_config')
    .select('id', { count: 'exact', head: true })
    .eq('account_id', accountId)
  const existing = count ?? 0
  if (existing >= MAX_NUMBERS) return { ok: false, status: 409, reason: 'limit' }

  const ctx = { phoneNumberId, wabaId }
  let displayPhone: string | null = null
  try {
    const info = await verifyPhoneNumber({ phoneNumberId, accessToken })
    displayPhone = typeof info?.display_phone_number === 'string' ? info.display_phone_number : null
  } catch (err) {
    return metaFail(err, 'verify_number', ctx)
  }
  try {
    const listed = await listWabaPhoneNumbers({ wabaId, accessToken })
    if (!phoneNumberBelongsToWaba(listed, phoneNumberId)) {
      return { ok: false, status: 400, reason: 'not_in_waba' }
    }
  } catch (err) {
    return metaFail(err, 'waba_phone_numbers', ctx)
  }

  let registeredAt: string | null = null
  if (pin) {
    try {
      await registerPhoneNumber({ phoneNumberId, accessToken, pin })
      registeredAt = new Date().toISOString()
    } catch (err) {
      return metaFail(err, 'register', ctx)
    }
  }
  try {
    await subscribeWabaToApp({ wabaId, accessToken })
  } catch (err) {
    return metaFail(err, 'subscribe_waba', ctx)
  }

  const now = new Date().toISOString()
  const { data, error } = await db
    .from('whatsapp_config')
    .insert({
      account_id: accountId,
      user_id: userId,
      phone_number_id: phoneNumberId,
      waba_id: wabaId,
      display_phone: displayPhone,
      access_token: encrypt(accessToken),
      verify_token: null,
      label: cleanNumberLabel(input.label),
      // The first number an account connects is its main number.
      is_primary: existing === 0,
      status: 'connected',
      connected_at: now,
      registered_at: registeredAt,
      subscribed_apps_at: now,
      updated_at: now,
    })
    .select(NUMBER_PUBLIC_COLUMNS)
    .single()
  if (error || !data) {
    console.error('[connect-number] insert failed:', error?.message)
    return { ok: false, status: 500, reason: 'save_failed' }
  }
  return { ok: true, number: data as unknown as PublicNumber, registered: registeredAt !== null }
}
