// ============================================================
// Opt-out / opt-in keyword matching.
//
// A message counts only when the WHOLE message is a keyword (after
// trimming, case folding and dropping surrounding punctuation), so
// "stop" opts out but "please stop by reception at 5" does not.
// CANCEL is deliberately not a default: for a hotel, "cancel" almost
// always means a booking, not marketing.
// ============================================================

export const DEFAULT_OPT_OUT_KEYWORDS: readonly string[] = [
  'STOP',
  'STOP ALL',
  'UNSUBSCRIBE',
  'OPT OUT',
  'OPTOUT',
  'STOP PROMOTIONS',
  // es / pt
  'BAJA',
  'PARAR',
  'SAIR',
  'DESCADASTRAR',
  // ko
  '중지',
  '수신거부',
];

export const DEFAULT_OPT_IN_KEYWORDS: readonly string[] = [
  'START',
  'SUBSCRIBE',
  'UNSTOP',
  'OPT IN',
  'OPTIN',
  // es / pt
  'ALTA',
  'INICIAR',
  'VOLTAR',
  // ko
  '시작',
  '수신동의',
];

export const MAX_KEYWORDS = 30;
export const MAX_KEYWORD_LEN = 40;

/** Upper-case, trim, collapse spaces, drop surrounding punctuation/emoji. */
export function normalizeKeyword(text: string): string {
  return text
    .normalize('NFKC')
    .trim()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .replace(/\s+/g, ' ')
    .toLocaleUpperCase('en-US');
}

/** Clean a user-entered keyword list: normalised, unique, bounded. */
export function cleanKeywordList(input: unknown): string[] | null {
  if (!Array.isArray(input)) return null;
  const out: string[] = [];
  for (const raw of input) {
    if (typeof raw !== 'string') continue;
    const k = normalizeKeyword(raw).slice(0, MAX_KEYWORD_LEN);
    if (k && !out.includes(k)) out.push(k);
    if (out.length >= MAX_KEYWORDS) break;
  }
  return out;
}

export interface ConsentSettings {
  enabled: boolean;
  optOutKeywords: readonly string[];
  optInKeywords: readonly string[];
}

export interface AccountConsentRow {
  consent_keywords_enabled?: boolean | null;
  opt_out_keywords?: string[] | null;
  opt_in_keywords?: string[] | null;
  opt_out_reply?: string | null;
  opt_in_reply?: string | null;
}

export function settingsFromRow(row: AccountConsentRow | null | undefined): ConsentSettings {
  return {
    enabled: row?.consent_keywords_enabled !== false,
    optOutKeywords: row?.opt_out_keywords?.length ? row.opt_out_keywords : DEFAULT_OPT_OUT_KEYWORDS,
    optInKeywords: row?.opt_in_keywords?.length ? row.opt_in_keywords : DEFAULT_OPT_IN_KEYWORDS,
  };
}

export type ConsentAction = 'opt_out' | 'opt_in';

export function matchConsentKeyword(
  text: string | null | undefined,
  settings: ConsentSettings,
): ConsentAction | null {
  if (!settings.enabled || !text) return null;
  // Long messages are conversation, not commands; skip the work.
  if (text.length > MAX_KEYWORD_LEN + 10) return null;
  const n = normalizeKeyword(text);
  if (!n) return null;
  if (settings.optOutKeywords.some((k) => normalizeKeyword(k) === n)) return 'opt_out';
  if (settings.optInKeywords.some((k) => normalizeKeyword(k) === n)) return 'opt_in';
  return null;
}
