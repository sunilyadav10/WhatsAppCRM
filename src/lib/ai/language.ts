import type { ChatMessage } from './types'

/**
 * Best-effort guess of the language a guest is writing in, from their
 * recent messages. Used to tell the model explicitly which language to
 * answer in, because a bare "Hi" or "Hello" gives a model too little to
 * go on and some models then drift into another language.
 *
 * Deliberately small and dependency-free: a script check covers the
 * non-Latin languages exactly, and a short word list separates the
 * common Latin-script ones. Returns null when it can't tell, in which
 * case the prompt falls back to "match the guest" guidance.
 */
export function detectGuestLanguage(messages: ChatMessage[]): string | null {
  // Newest guest messages first: the current language matters most.
  const guest = messages
    .filter((m) => m.role === 'user')
    .map((m) => m.content)
    .reverse()
  if (guest.length === 0) return null

  // A clear script in the latest messages decides on its own.
  for (const text of guest.slice(0, 3)) {
    const script = scriptLanguage(text)
    if (script) return script
  }

  // Latin script: score words across the recent guest messages, newest
  // weighted highest, and only answer when one language clearly leads.
  const scores = new Map<string, number>()
  guest.slice(0, 6).forEach((text, i) => {
    const weight = 1 / (i + 1)
    for (const word of words(text)) {
      for (const [lang, list] of LATIN_WORDS) {
        if (list.has(word)) scores.set(lang, (scores.get(lang) ?? 0) + weight)
      }
    }
  })
  const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1])
  if (ranked.length === 0) return null
  if (ranked.length > 1 && ranked[0][1] - ranked[1][1] < 0.5) return null
  return ranked[0][0]
}

const SCRIPTS: Array<[RegExp, string]> = [
  [/[ऀ-ॿ]/, 'Hindi'],
  [/[؀-ۿ]/, 'Arabic'],
  [/[֐-׿]/, 'Hebrew'],
  [/[Ѐ-ӿ]/, 'Russian'],
  [/[฀-๿]/, 'Thai'],
  [/[가-힯]/, 'Korean'],
  [/[぀-ヿ]/, 'Japanese'],
  [/[一-鿿]/, 'Chinese'],
  [/[஀-௿]/, 'Tamil'],
  [/[ఀ-౿]/, 'Telugu'],
  [/[ঀ-৿]/, 'Bengali'],
  [/[઀-૿]/, 'Gujarati'],
  [/[਀-੿]/, 'Punjabi'],
  [/[ಀ-೿]/, 'Kannada'],
  [/[ഀ-ൿ]/, 'Malayalam'],
  [/[Ͱ-Ͽ]/, 'Greek'],
]

function scriptLanguage(text: string): string | null {
  // Ignore emoji and symbols: only letters say anything about language.
  for (const [re, lang] of SCRIPTS) {
    if (re.test(text)) return lang
  }
  return null
}

function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFC')
    .split(/[^\p{L}']+/u)
    .filter(Boolean)
}

const LATIN_WORDS: Array<[string, Set<string>]> = [
  [
    'English',
    new Set([
      'hi', 'hello', 'hey', 'thanks', 'thank', 'you', 'please', 'the', 'and', 'is', 'are', 'do', 'have',
      'room', 'book', 'booking', 'can', 'i', 'we', 'my', 'need', 'want', 'what', 'when', 'how', 'good',
      'morning', 'evening', 'night', 'yes', 'ok', 'okay', 'for', 'with', 'would', 'like', 'check',
    ]),
  ],
  [
    'Spanish',
    new Set([
      'hola', 'gracias', 'por', 'favor', 'quiero', 'tienen', 'habitación', 'habitacion', 'reserva',
      'buenos', 'buenas', 'días', 'dias', 'noches', 'para', 'necesito', 'cuánto', 'cuanto', 'sí',
      'el', 'la', 'los', 'las', 'una', 'que', 'es', 'está', 'esta', 'con', 'mañana', 'cómo', 'como',
    ]),
  ],
  [
    'Portuguese',
    new Set([
      'olá', 'ola', 'obrigado', 'obrigada', 'quarto', 'reserva', 'bom', 'boa', 'dia', 'noite', 'tarde',
      'vocês', 'voces', 'você', 'voce', 'preciso', 'quero', 'não', 'nao', 'sim', 'uma', 'com', 'para',
      'quanto', 'amanhã', 'está', 'é',
    ]),
  ],
  [
    'French',
    new Set([
      'bonjour', 'bonsoir', 'merci', 'chambre', 'réservation', 'reservation', 'je', 'nous', 'vous',
      'avez', 'une', 'est', 'pour', 'avec', 'oui', 'non', 'demain', 'combien', 'salut',
    ]),
  ],
  [
    'German',
    new Set([
      'hallo', 'danke', 'bitte', 'zimmer', 'buchung', 'ich', 'wir', 'sie', 'haben', 'ein', 'eine', 'ist',
      'für', 'mit', 'ja', 'nein', 'morgen', 'guten', 'tag', 'abend', 'wie', 'viel',
    ]),
  ],
  [
    'Italian',
    new Set([
      'ciao', 'grazie', 'camera', 'prenotazione', 'buongiorno', 'buonasera', 'vorrei', 'avete', 'una',
      'per', 'con', 'sì', 'domani', 'quanto', 'sono', 'siamo',
    ]),
  ],
]

/**
 * The prompt paragraph that pins the reply language. Placed last in the
 * system prompt so it outranks a business context or knowledge base
 * written in another language.
 */
export function languageInstruction(language: string | null): string {
  if (language) {
    return (
      `Language: the customer is writing in ${language}. Write your reply in ${language} only. ` +
      'Do this even if the business context, the knowledge base or earlier business replies are in a different language.'
    )
  }
  return (
    "Language: reply in the language of the customer's most recent message. If it is too short to tell (for example a " +
    'greeting like "Hi"), use the language of their earlier messages, and if that is still unclear, use English. ' +
    'Never switch to a language the customer has not used, even if the business context or knowledge base is in one.'
  )
}
