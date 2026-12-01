import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Click to WhatsApp ads (and post boosts) attach a `referral` to the
 * first message a customer sends from the ad. We keep the first one on
 * the contact (first touch) and the latest (last touch), so the team can
 * see which ad brought someone in and segment by it (migration 075).
 */

export interface AdReferral {
  source_type?: string;
  source_id?: string;
  source_url?: string;
  headline?: string;
  body?: string;
  media_type?: string;
  image_url?: string;
  video_url?: string;
  thumbnail_url?: string;
  ctwa_clid?: string;
  /** When we received it (ISO). */
  received_at: string;
}

const KEYS = [
  'source_type',
  'source_id',
  'source_url',
  'headline',
  'body',
  'media_type',
  'image_url',
  'video_url',
  'thumbnail_url',
  'ctwa_clid',
] as const;

const URL_KEYS = new Set(['source_url', 'image_url', 'video_url', 'thumbnail_url']);

/** Pick the known fields from a raw referral; null when there is nothing useful. */
export function parseAdReferral(raw: unknown, receivedAt: Date = new Date()): AdReferral | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const out: AdReferral = { received_at: receivedAt.toISOString() };
  let useful = false;
  for (const key of KEYS) {
    const value = src[key];
    if (typeof value !== 'string' && typeof value !== 'number') continue;
    const text = String(value).trim().slice(0, key === 'body' ? 1000 : 500);
    if (!text) continue;
    // Only keep web links; anything else in a URL field is dropped.
    if (URL_KEYS.has(key) && !/^https?:\/\//i.test(text)) continue;
    out[key] = text;
    if (key === 'source_id' || key === 'source_url' || key === 'headline' || key === 'ctwa_clid') useful = true;
  }
  return useful ? out : null;
}

/** Store the referral on the contact: always as the latest, first one kept. */
export async function recordAdReferral(
  db: SupabaseClient,
  contactId: string,
  referral: AdReferral,
): Promise<void> {
  const { error } = await db
    .from('contacts')
    .update({ ad_last: referral, ad_last_at: referral.received_at })
    .eq('id', contactId);
  if (error) {
    console.error('[webhook] storing ad referral failed:', error.message);
    return;
  }
  const { error: firstError } = await db
    .from('contacts')
    .update({ ad_first: referral })
    .eq('id', contactId)
    .is('ad_first', null);
  if (firstError) console.error('[webhook] storing first ad referral failed:', firstError.message);
}

/** Short label for the contact panel: the ad headline, else its id. */
export function adLabel(referral: Partial<AdReferral> | null | undefined): string | null {
  if (!referral) return null;
  return referral.headline || referral.source_id || referral.source_url || null;
}
