import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { decrypt } from '@/lib/whatsapp/encryption'
import { resolveContactSendTarget } from '@/lib/whatsapp/wa-identity'
import {
  FORM_LIMITS,
  listPublishedForms,
  newFormToken,
  readFormStart,
  sendFormMessage,
} from '@/lib/whatsapp/forms'
import type { InteractiveButtonsPayload } from '@/lib/whatsapp/interactive'
import { getT } from '@/lib/i18n/translate'
import { loadSendingNumber } from '@/lib/whatsapp/numbers'

const t = getT('Api')

const WINDOW_MS = 24 * 60 * 60 * 1000

function bad(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status })
}

/** Credentials of the number the chat runs on, else the main number. */
async function loadCredentials(accountId: string, conversationId?: string | null) {
  const { data } = await loadSendingNumber<{
    phone_number_id: string | null
    access_token: string | null
    waba_id: string | null
  }>(supabaseAdmin(), accountId, { conversationId: conversationId || null }, 'phone_number_id, access_token, waba_id')
  if (!data?.phone_number_id || !data.access_token) return null
  return {
    phoneNumberId: data.phone_number_id as string,
    wabaId: (data.waba_id as string | null) ?? null,
    accessToken: decrypt(data.access_token as string),
  }
}

/**
 * GET /api/whatsapp/forms  (agent+)
 * Published WhatsApp forms (Meta WhatsApp Flows) on the account's
 * WhatsApp Business Account.
 */
export async function GET(request?: Request) {
  try {
    const { accountId, userId } = await requireRole('agent')
    const limit = checkRateLimit(`forms-list:${userId}`, RATE_LIMITS.send)
    if (!limit.success) return rateLimitResponse(limit)

    const conversationParam = request ? new URL(request.url).searchParams.get('conversation_id') : null
    const conversationId = conversationParam && /^[0-9a-f-]{36}$/i.test(conversationParam) ? conversationParam : null
    const creds = await loadCredentials(accountId, conversationId)
    if (!creds) return bad(t('forms.notConnected'), 409)
    if (!creds.wabaId) return bad(t('forms.noBusinessAccount'), 409)
    try {
      const forms = await listPublishedForms({ wabaId: creds.wabaId, accessToken: creds.accessToken })
      return NextResponse.json({ forms })
    } catch (err) {
      console.error('[forms GET] Meta error:', err)
      return bad(t('forms.loadFailed', { message: err instanceof Error ? err.message : '' }), 502)
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}

/**
 * POST /api/whatsapp/forms  (agent+)
 * Send a published form into an open chat. Body:
 * { conversation_id, flow_id, flow_name, body, cta, header? }
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')
    const limit = checkRateLimit(`send:${userId}`, RATE_LIMITS.send)
    if (!limit.success) return rateLimitResponse(limit)

    const input = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!input) return bad(t('common.invalidRequestBody'))
    const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
    const conversationId = str(input.conversation_id)
    const flowId = str(input.flow_id)
    const flowName = str(input.flow_name) || flowId
    const body = str(input.body)
    const cta = str(input.cta)
    const header = str(input.header)

    if (!conversationId || !/^[0-9]{1,32}$/.test(flowId)) return bad(t('forms.pickForm'))
    if (!body || body.length > FORM_LIMITS.bodyMax) return bad(t('forms.bodyInvalid', { max: FORM_LIMITS.bodyMax }))
    if (!cta || cta.length > FORM_LIMITS.ctaMax) return bad(t('forms.ctaInvalid', { max: FORM_LIMITS.ctaMax }))
    if (header.length > FORM_LIMITS.headerMax) return bad(t('forms.headerInvalid', { max: FORM_LIMITS.headerMax }))

    const { data: conversation } = await supabase
      .from('conversations')
      .select('id, contact_id, last_inbound_at')
      .eq('id', conversationId)
      .eq('account_id', accountId)
      .maybeSingle()
    if (!conversation) return bad(t('common.conversationNotFound'), 404)

    const lastInbound = conversation.last_inbound_at ? Date.parse(conversation.last_inbound_at as string) : NaN
    if (!Number.isFinite(lastInbound) || Date.now() - lastInbound > WINDOW_MS) {
      return bad(t('forms.windowClosed'))
    }

    const admin = supabaseAdmin()
    const { data: contact } = await admin
      .from('contacts')
      .select('id, phone, wa_user_id')
      .eq('id', conversation.contact_id as string)
      .eq('account_id', accountId)
      .maybeSingle()
    const target = resolveContactSendTarget(contact)
    if (!contact || !target) return bad(t('send.contactNotFound'), 404)

    const creds = await loadCredentials(accountId, conversationId)
    if (!creds) return bad(t('forms.notConnected'), 409)

    let start
    try {
      start = await readFormStart({ flowId, accessToken: creds.accessToken })
    } catch (err) {
      console.error('[forms POST] reading form failed:', err)
      return bad(t('forms.readFailed'), 502)
    }
    if (!start.dataExchange && !start.screen) return bad(t('forms.readFailed'), 502)

    const flowToken = newFormToken()
    let waMessageId: string
    try {
      const sent = await sendFormMessage({
        phoneNumberId: creds.phoneNumberId,
        accessToken: creds.accessToken,
        to: target.target,
        flowId,
        flowToken,
        body,
        cta,
        header: header || undefined,
        start,
      })
      waMessageId = sent.messageId
    } catch (err) {
      console.error('[forms POST] send failed:', err)
      return bad(t('forms.sendFailed', { message: err instanceof Error ? err.message : '' }), 502)
    }

    // Shown in the chat like other interactive messages: the text and
    // the form's button.
    const payload: InteractiveButtonsPayload = {
      kind: 'buttons',
      body,
      header: header || undefined,
      buttons: [{ id: flowToken, title: cta }],
    }
    const now = new Date().toISOString()
    const { data: message, error: msgError } = await supabase
      .from('messages')
      .insert({
        conversation_id: conversationId,
        sender_type: 'agent',
        sender_id: userId,
        content_type: 'interactive',
        content_text: body,
        interactive_payload: payload,
        message_id: waMessageId,
        status: 'sent',
      })
      .select('id')
      .single()
    if (msgError) console.error('[forms POST] saving message failed:', msgError.message)

    const { error: sendRowError } = await admin.from('whatsapp_form_sends').insert({
      account_id: accountId,
      conversation_id: conversationId,
      contact_id: contact.id,
      flow_id: flowId,
      flow_name: flowName.slice(0, 200),
      flow_token: flowToken,
      message_id: message?.id ?? null,
      sent_by: userId,
    })
    if (sendRowError) console.error('[forms POST] saving form send failed:', sendRowError.message)

    await supabase
      .from('conversations')
      .update({ last_message_text: body.slice(0, 200), last_message_at: now, updated_at: now })
      .eq('id', conversationId)
      .eq('account_id', accountId)

    return NextResponse.json({ success: true, whatsapp_message_id: waMessageId })
  } catch (err) {
    return toErrorResponse(err)
  }
}
