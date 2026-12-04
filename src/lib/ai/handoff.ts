import type { ChatMessage } from './types'
import { getT, type Translate } from '@/lib/i18n/translate'

/** Longest the quoted customer message runs before we ellipsize it —
 *  keeps the internal note to a glanceable one-liner. */
const MAX_QUOTE_LEN = 160

/** Why the bot stopped. Shown to whoever picks the chat up, so it must
 *  tell the truth: a reply cap and a "can't help" read very differently. */
export type HandoffKind = 'unanswered' | 'cap' | 'team' | 'flow'

/** Longest model-written reason we keep in the note. */
const MAX_REASON_LEN = 120

/**
 * Build the short internal note the auto-reply bot leaves on a
 * conversation when it stops replying. Deterministic: composed from
 * context we already have (no extra LLM call), so it can't fail or add
 * latency to the handoff.
 *
 * Reads as, e.g.:
 *   "AI agent handed off after 2 replies. Reason: the customer asked
 *    for a manager. Last customer message: “can I speak to a manager?”"
 *   "AI agent reached its limit of 20 replies for this customer session
 *    and stopped replying. Last customer message: “...”"
 *
 * `replyCount` is the bot's auto-reply tally for the session (0 when it
 * bailed on the very first inbound without answering).
 */
export function buildHandoffSummary(args: {
  messages: ChatMessage[]
  replyCount: number
  /** Defaults to 'unanswered' (the model asked for a person). */
  kind?: HandoffKind
  /** Model-written reason for an 'unanswered' handoff, or the node note
   *  for a 'flow' handoff. */
  reason?: string | null
  /** The reply cap, for kind 'cap'. */
  max?: number
  /** Team name, for kind 'team'. */
  team?: string
}, t: Translate = getT('Handoff')): string {
  const { messages, replyCount, kind = 'unanswered' } = args

  const lastCustomer = [...messages]
    .reverse()
    .find((m) => m.role === 'user' && m.content.trim())

  let base: string
  if (kind === 'cap') {
    base = t('summaryCap', { max: args.max ?? replyCount })
  } else if (kind === 'flow') {
    // A flow's handoff node: the reason is the note the flow's author
    // wrote on that node, when there is one.
    const note = args.reason?.trim().replace(/[.\s]+$/, '')
    base = t('summaryFlow') + (note ? t('note', { note: truncate(note, MAX_REASON_LEN) }) : '')
  } else if (kind === 'team') {
    base = t('summaryTeam', { count: replyCount, team: args.team ?? '' })
  } else {
    const reason = args.reason?.trim().replace(/[.\s]+$/, '')
    base =
      t('summary', { count: replyCount }) +
      (reason ? t('reason', { reason: truncate(reason, MAX_REASON_LEN) }) : t('reasonUnknown'))
  }

  if (!lastCustomer) return base

  const quote = truncate(lastCustomer.content.trim(), MAX_QUOTE_LEN)
  return base + t('lastMessage', { message: quote })
}

function truncate(text: string, max: number): string {
  const collapsed = text.replace(/\s+/g, ' ')
  if (collapsed.length <= max) return collapsed
  return `${collapsed.slice(0, max - 1).trimEnd()}…`
}
