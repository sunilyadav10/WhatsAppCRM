// Read the message Meta's Embedded Signup popup posts back to the page.
// Only messages from a facebook.com origin count.

/** Message the signup popup posts back: the WABA and number picked. */
export function readSignupMessage(origin: string, data: unknown): { phoneNumberId: string; wabaId: string } | 'cancel' | null {
  let host = '';
  try {
    host = new URL(origin).hostname;
  } catch {
    return null;
  }
  if (host !== 'facebook.com' && !host.endsWith('.facebook.com')) return null;
  let parsed: unknown = data;
  if (typeof data === 'string') {
    try {
      parsed = JSON.parse(data);
    } catch {
      return null;
    }
  }
  const msg = parsed as { type?: string; event?: string; data?: { phone_number_id?: unknown; waba_id?: unknown } } | null;
  if (!msg || msg.type !== 'WA_EMBEDDED_SIGNUP') return null;
  if (msg.event === 'CANCEL') return 'cancel';
  const phone = msg.data?.phone_number_id;
  const waba = msg.data?.waba_id;
  if (typeof phone === 'string' && typeof waba === 'string' && /^\d+$/.test(phone) && /^\d+$/.test(waba)) {
    return { phoneNumberId: phone, wabaId: waba };
  }
  return null;
}
