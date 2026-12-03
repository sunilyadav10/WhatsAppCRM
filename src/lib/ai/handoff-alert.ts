import type { SupabaseClient } from '@supabase/supabase-js'
import type { ChatMessage } from './types'
import { detectGuestLanguage } from './language'

/**
 * What the customer is told when the assistant stops (hands over or
 * reaches its reply limit), so they are never left waiting in silence.
 * One short line per language the guest detector knows; anything else
 * gets English. An admin can replace it with their own wording in
 * Settings > AI (ai_configs.handoff_message).
 */
const HOLDING_LINES: Record<string, string> = {
  English: 'Thank you for your message. I am passing this to a colleague who can help, and they will reply here shortly.',
  Hindi: 'आपके संदेश के लिए धन्यवाद। मैं इसे अपने एक सहयोगी को भेज रहा हूँ जो आपकी मदद कर सकते हैं, वे जल्द ही यहीं जवाब देंगे।',
  Spanish: 'Gracias por tu mensaje. Lo paso a un compañero que puede ayudarte y te responderá aquí en breve.',
  Portuguese: 'Obrigado pela sua mensagem. Vou passar para um colega que pode ajudar, e ele responderá aqui em breve.',
  French: 'Merci pour votre message. Je le transmets à un collègue qui pourra vous aider, il vous répondra ici sous peu.',
  German: 'Vielen Dank für Ihre Nachricht. Ich gebe sie an einen Kollegen weiter, der Ihnen helfen kann. Er antwortet Ihnen hier in Kürze.',
  Italian: 'Grazie per il tuo messaggio. Lo passo a un collega che può aiutarti e ti risponderà qui a breve.',
  Arabic: 'شكرًا لرسالتك. سأحولها إلى أحد زملائي ليساعدك، وسيرد عليك هنا قريبًا.',
}

/** The line to send the customer when the assistant stops. */
export function holdingLine(messages: ChatMessage[], custom?: string | null): string {
  const own = custom?.trim()
  if (own) return own
  const language = detectGuestLanguage(messages)
  return (language && HOLDING_LINES[language]) || HOLDING_LINES.English
}

/**
 * Tell the person who now owns the chat that the assistant stopped and
 * why (in-app notification). Best-effort: a failure is logged and never
 * stops the handoff itself.
 */
export async function notifyHandoff(
  db: SupabaseClient,
  conversationId: string,
  reason: string,
): Promise<void> {
  try {
    const { error } = await db.rpc('notify_ai_handoff', {
      p_conversation: conversationId,
      p_reason: reason,
    })
    if (error) console.warn('[ai handoff] notification failed:', error.message)
  } catch (err) {
    console.warn('[ai handoff] notification failed:', err)
  }
}
