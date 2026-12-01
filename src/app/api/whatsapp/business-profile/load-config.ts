import type { SupabaseClient } from '@supabase/supabase-js'
import { decrypt } from '@/lib/whatsapp/encryption'

/** The connected number's id and decrypted token, or null when not connected. */
export async function loadConnectedNumber(
  supabase: SupabaseClient,
  accountId: string,
): Promise<{ phoneNumberId: string; accessToken: string } | null> {
  const { data: config } = await supabase
    .from('whatsapp_config')
    .select('phone_number_id, access_token, status')
    .eq('account_id', accountId)
    .eq('is_primary', true)
    .maybeSingle()
  if (!config || config.status !== 'connected' || !config.phone_number_id) return null
  return { phoneNumberId: config.phone_number_id, accessToken: decrypt(config.access_token) }
}

export function metaMessage(err: unknown): string {
  return err instanceof Error && err.message ? err.message : 'Meta did not accept the change.'
}
