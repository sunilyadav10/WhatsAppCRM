import type { Automation } from '@/types'
import { dispatchConversationAssigned, triggerMatches } from '@/lib/automations/engine'
import { supabaseAdmin } from './admin-client'
import { loadAiConfig } from './config'
import { buildConversationContext } from './context'
import { retrieveKnowledge } from './knowledge'
import { generateReply } from './generate'
import { buildSystemPrompt } from './defaults'
import { buildHandoffSummary } from './handoff'
import { holdingLine, notifyHandoff } from './handoff-alert'
import { logAiUsage } from './usage'
import { latestUserMessage } from './query'
import {
  engineSendText,
  loadAccountMetaCredentials,
} from '@/lib/flows/meta-send'
import { sendTypingIndicator } from '@/lib/whatsapp/meta-api'
import { checkRateLimit, RATE_LIMITS } from '@/lib/rate-limit'
import { extractAgentActions, hasAgentActions, resolveAgentActions } from './agent-actions'
import { applyAgentActions, loadAgentContext } from './agent-run'

interface DispatchArgs {
  /** Tenancy key — drives config, contact, and whatsapp_config lookups. */
  accountId: string
  conversationId: string
  contactId: string
  /** The account's WhatsApp config owner, used for the outbound send's
   *  audit columns (mirrors how the flow runner passes it through). */
  configOwnerUserId: string
  /** Meta's wamid of the customer message we're replying to. When set,
   *  a typing indicator (which also marks it read) is shown while the
   *  reply is generated. Optional so older callers keep working. */
  inboundMessageId?: string
  /** Text of that customer message. Lets a keyword automation that does
   *  not match it leave the AI free to answer. */
  messageText?: string
}

/**
 * AI auto-reply for a freshly-arrived inbound message.
 *
 * Invoked from the WhatsApp webhook's `after()` block, only when no
 * deterministic flow consumed the message (flows win). Mirrors the flow
 * runner's contract: it owns its try/catch and NEVER throws — a failing
 * or slow LLM call must not affect the webhook's 200 to Meta.
 *
 * Eligibility gates (any → silent no-op):
 *   - AI off / auto-reply disabled for the account
 *   - a human agent is assigned (they own the thread)
 *   - auto-reply was disabled for this conversation (prior handoff)
 *   - the per-session reply cap is reached (pauses with a note)
 *   - there's nothing to reply to
 *
 * The 24h WhatsApp session window is inherently open here — we're
 * reacting to a customer message that just landed — so no separate
 * window check is needed.
 */
export async function dispatchInboundToAiReply(
  args: DispatchArgs,
): Promise<void> {
  const {
    accountId,
    conversationId,
    contactId,
    configOwnerUserId,
    inboundMessageId,
    messageText,
  } = args

  try {
    const db = supabaseAdmin()

    const config = await loadAiConfig(db, accountId)
    if (!config || !config.autoReplyEnabled) return

    // Deterministic, user-configured responders win over the LLM — the
    // caller already excludes messages a Flow consumed. Message-level
    // automations (`new_message_received` / `keyword_match`) are
    // dispatched independently for this same inbound and may send their
    // own reply, so we stand down when one of them will answer this
    // message, to avoid double-texting the customer. A keyword automation
    // only counts when its keyword is in this message: otherwise one
    // "price" keyword would silence the AI for every other question.
    // (Relationship triggers like `first_inbound_message` don't count;
    // they're not per-message auto-responders.)
    const { data: autoResponders } = await db
      .from('automations')
      .select('id, trigger_type, trigger_config')
      .eq('account_id', accountId)
      .eq('is_active', true)
      .in('trigger_type', ['new_message_received', 'keyword_match'])
      .limit(200)
    const willAnswer = (autoResponders ?? []).some((a) => {
      if (a.trigger_type !== 'keyword_match' || !messageText) return true
      return triggerMatches(a as unknown as Automation, { message_text: messageText })
    })
    if (willAnswer) return

    const { data: conv, error: convErr } = await db
      .from('conversations')
      .select('assigned_agent_id, ai_autoreply_disabled, ai_reply_count')
      .eq('id', conversationId)
      .maybeSingle()
    if (convErr || !conv) return
    if (conv.assigned_agent_id) return // a human owns this thread
    if (conv.ai_autoreply_disabled) return // handed off / turned off here

    // The reply cap is per customer session, not for the life of the
    // chat: a customer writing again after a quiet day starts afresh.
    if (
      conv.ai_reply_count > 0 &&
      inboundMessageId &&
      (await startsNewSession(db, conversationId, inboundMessageId))
    ) {
      await db
        .from('conversations')
        .update({ ai_reply_count: 0 })
        .eq('id', conversationId)
      conv.ai_reply_count = 0
    }

    const messages = await buildConversationContext(db, conversationId)
    if (messages.length === 0) return

    // Cheap early-out; the authoritative cap check is the atomic claim
    // below (this read can race a concurrent inbound). Reaching the cap
    // pauses the bot with a note saying so, so the inbox never shows a
    // silent bot with no reason.
    if (conv.ai_reply_count >= config.autoReplyMaxPerConversation) {
      const summary = buildHandoffSummary({
        messages,
        replyCount: conv.ai_reply_count,
        kind: 'cap',
        max: config.autoReplyMaxPerConversation,
      })
      // Only the inbound that actually pauses the bot tells the customer
      // and the team, so a burst of messages never repeats it.
      if (await pauseForCap(db, { conversationId, summary })) {
        await engineSendText({
          accountId,
          userId: configOwnerUserId,
          conversationId,
          contactId,
          text: holdingLine(messages, config.handoffMessage),
          aiGenerated: true,
        })
        await notifyHandoff(db, conversationId, summary)
      }
      return
    }

    // Account-wide throttle on the shared BYO key. The per-conversation
    // cap bounds one thread; this bounds a burst across many threads (a
    // marketing blast landing 200 replies at once) so we never run the
    // owner's key past the provider's rate limit. Over the limit → skip
    // the auto-reply; the inbound still sits in the inbox for a human.
    const acctLimit = checkRateLimit(
      `ai-autoreply:${accountId}`,
      RATE_LIMITS.aiAutoReplyAccount,
    )
    if (!acctLimit.success) {
      console.warn(
        `[ai auto-reply] account ${accountId} hit the per-account rate limit — skipping this inbound.`,
      )
      return
    }

    // Every gate has passed — we're committed to attempting a reply, so
    // show the customer "typing…" (and mark their message read) while the
    // retrieval + LLM round trips run. Meta clears the indicator after
    // 25 s or when our reply lands, whichever is first, so there's
    // nothing to undo on the handoff / no-text path. Strictly
    // best-effort: a failed indicator must never cost us the reply.
    if (inboundMessageId) {
      await showTypingIndicator(db, accountId, inboundMessageId, conversationId)
    }

    // Ground the reply in the account's knowledge base (best-effort).
    const knowledge = await retrieveKnowledge(
      db,
      accountId,
      config,
      latestUserMessage(messages),
    )

    // Actions the admin switched on (tag, team, close, customer record).
    const allowed = config.agentActions ?? []
    const agent = await loadAgentContext(db, { accountId, contactId, allowed })

    const systemPrompt = buildSystemPrompt({
      userPrompt: config.systemPrompt,
      mode: 'auto_reply',
      knowledge,
      transcript: messages,
      agent: agent.prompt,
    })

    const generated = await generateReply({
      config,
      systemPrompt,
      messages,
    })
    const { handoff, usage } = generated
    const extracted = extractAgentActions(generated.text)
    const text = extracted.text
    const actions = resolveAgentActions(extracted.requested, allowed, {
      tags: agent.tags,
      teams: agent.teams,
    })

    // Record token spend on the account's BYO key. Fire-and-forget so it
    // never adds latency to the customer-facing send: `logAiUsage`
    // swallows its own errors, so the floating promise can't reject.
    // Logged regardless of handoff — the provider call happened either
    // way.
    void logAiUsage(db, {
      accountId,
      conversationId,
      mode: 'auto_reply',
      provider: config.provider,
      model: config.model,
      usage,
    })

    if (handoff || (!text && !hasAgentActions(actions))) {
      // The model can't (or shouldn't) answer — stop auto-replying on
      // this thread and hand it to a human. We (a) pause the bot here
      // (sticky until re-enabled), (b) route the conversation to the
      // configured handoff agent — null leaves it in the shared queue —
      // and (c) leave a short internal note so whoever picks it up has
      // context. Assigning fires the `on_conversation_assigned` trigger,
      // which notifies the agent, and (d) send an in-app notification
      // with the reason. A short holding line ("a colleague will follow
      // up") goes to the customer first, so they are never left waiting
      // in silence. It uses a reply slot like any other bot message.
      // The model's own line wins; otherwise the configured or built-in
      // acknowledgement in the customer's language.
      const holding = text || holdingLine(messages, config.handoffMessage)
      let sentHolding = false
      {
        const { data: slot } = await db.rpc('claim_ai_reply_slot', {
          conversation_id: conversationId,
          max_replies: config.autoReplyMaxPerConversation,
        })
        if (slot === true) {
          await engineSendText({
            accountId,
            userId: configOwnerUserId,
            conversationId,
            contactId,
            text: holding,
            aiGenerated: true,
          })
          sentHolding = true
        }
      }
      const summary = buildHandoffSummary({
        messages,
        replyCount: (conv.ai_reply_count ?? 0) + (sentHolding ? 1 : 0),
        kind: 'unanswered',
        reason: generated.handoffReason ?? null,
      })
      await db
        .from('conversations')
        .update({ ai_autoreply_disabled: true, ai_handoff_summary: summary })
        .eq('id', conversationId)
      // Only set the assignee when a target is configured AND the thread
      // isn't already owned — never stomp an existing human assignment.
      if (config.handoffAgentId) {
        const { data: handed } = await db
          .from('conversations')
          .update({ assigned_agent_id: config.handoffAgentId })
          .eq('id', conversationId)
          .is('assigned_agent_id', null)
          .select('id')
        if (handed && handed.length > 0) {
          await dispatchConversationAssigned({
            accountId,
            conversationId,
            agentId: config.handoffAgentId,
          })
        }
      }
      // Tell whoever now owns the chat (assignee, else admins) and why.
      await notifyHandoff(db, conversationId, summary)
      return
    }

    if (
      inboundMessageId &&
      (await hasNewerInbound(db, conversationId, inboundMessageId))
    ) {
      return
    }

    // Atomically claim a reply slot: the cap check + increment happen in
    // one UPDATE, so concurrent inbounds can never overshoot the cap. If
    // another inbound just took the last slot, `claimed` is false and we
    // skip the send. (We consume a slot slightly before the send lands —
    // fail-safe: under-reply rather than over-reply.)
    const { data: claimed, error: claimErr } = await db.rpc(
      'claim_ai_reply_slot',
      {
        conversation_id: conversationId,
        max_replies: config.autoReplyMaxPerConversation,
      },
    )
    if (claimErr) {
      // A real error here (vs. losing the cap race) is almost always a
      // deploy issue — e.g. `claim_ai_reply_slot` not EXECUTE-able by the
      // service role, or the migration not applied. Log it loudly: a
      // silent return makes "auto-reply never fires" undiagnosable.
      console.error('[ai auto-reply] claim_ai_reply_slot failed:', claimErr)
      return
    }
    if (claimed !== true) return

    if (text) {
      await engineSendText({
        accountId,
        userId: configOwnerUserId,
        conversationId,
        contactId,
        text,
        aiGenerated: true,
      })
    }

    // Act after the reply, so a closing "you're welcome" lands before the
    // chat closes and a routed customer is told first.
    if (hasAgentActions(actions)) {
      await applyAgentActions(db, {
        accountId,
        conversationId,
        contactId,
        actions,
        handoffSummary: buildHandoffSummary({
          messages,
          replyCount: (conv.ai_reply_count ?? 0) + (text ? 1 : 0),
          kind: 'team',
          team: actions.team?.name,
        }),
      })
    }
  } catch (err) {
    console.error('[ai auto-reply] dispatch failed:', err)
  }
}

/** Quiet gap after which a customer's next message starts a new session
 *  with a fresh reply budget. Matches WhatsApp's 24-hour service window. */
export const AI_SESSION_GAP_MS = 24 * 60 * 60 * 1000

/**
 * True when the customer message before this one is more than a day
 * older than it, i.e. this message opens a new customer session.
 */
async function startsNewSession(
  db: ReturnType<typeof supabaseAdmin>,
  conversationId: string,
  inboundMessageId: string,
): Promise<boolean> {
  const { data, error } = await db
    .from('messages')
    .select('message_id, created_at')
    .eq('conversation_id', conversationId)
    .eq('sender_type', 'customer')
    .order('created_at', { ascending: false })
    .limit(2)
  if (error || !data || data.length < 2) return false
  const [latest, previous] = data
  if (latest.message_id !== inboundMessageId) return false
  const gap = Date.parse(latest.created_at) - Date.parse(previous.created_at)
  return Number.isFinite(gap) && gap > AI_SESSION_GAP_MS
}

/** Pause the bot on a thread that used up its reply budget, once.
 *  True only for the call that actually paused it. */
async function pauseForCap(
  db: ReturnType<typeof supabaseAdmin>,
  args: { conversationId: string; summary: string },
): Promise<boolean> {
  const { data, error } = await db
    .from('conversations')
    .update({ ai_autoreply_disabled: true, ai_handoff_summary: args.summary })
    .eq('id', args.conversationId)
    .eq('ai_autoreply_disabled', false)
    .select('id')
  return !error && Array.isArray(data) && data.length > 0
}

async function hasNewerInbound(
  db: ReturnType<typeof supabaseAdmin>,
  conversationId: string,
  inboundMessageId: string,
): Promise<boolean> {
  const { data, error } = await db
    .from('messages')
    .select('message_id')
    .eq('conversation_id', conversationId)
    .eq('sender_type', 'customer')
    .order('created_at', { ascending: false })
    .limit(1)
  if (error || !data || data.length === 0) return false
  return data[0].message_id !== inboundMessageId
}

/**
 * Best-effort "typing…" for the inbound we're about to answer. Swallows
 * every failure (no WhatsApp config, bad token, Meta 4xx) with a warning
 * — the indicator is cosmetic, the reply is not.
 */
async function showTypingIndicator(
  db: ReturnType<typeof supabaseAdmin>,
  accountId: string,
  inboundMessageId: string,
  conversationId: string,
): Promise<void> {
  try {
    const { phoneNumberId, accessToken } = await loadAccountMetaCredentials(
      db,
      accountId,
      conversationId,
    )
    await sendTypingIndicator({
      phoneNumberId,
      accessToken,
      messageId: inboundMessageId,
    })
  } catch (err) {
    console.warn('[ai auto-reply] typing indicator failed (continuing):', err)
  }
}
