// ============================================================
// WhatsApp Flows ("forms"): forms built and published in Meta's
// WhatsApp Manager, sent from the inbox, answered inside WhatsApp.
//
// We call them forms in the app, because "flows" already names the
// app's own chatbot builder. Pieces:
//   * listPublishedForms   GET /{waba}/flows, published ones only
//   * readFormStart        the first screen (and whether the form uses
//                          a data endpoint), read from the flow JSON
//   * sendFormMessage      the interactive "flow" message
//   * parseFormReply       the customer's answers (nfm_reply) as fields
// ============================================================

import { META_API_BASE } from './graph-version'
import { isMetaMediaUrl, recipientFields } from './meta-api'

import type { PublishedForm } from './forms-shared'

export { FORM_LIMITS, type PublishedForm } from './forms-shared'

const FETCH_TIMEOUT_MS = 10_000

async function graphGet<T>(path: string, accessToken: string): Promise<T> {
  const response = await fetch(`${META_API_BASE}/${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  const data = (await response.json().catch(() => null)) as (T & { error?: { message?: string } }) | null
  if (!response.ok || !data) {
    throw new Error(data?.error?.message || `Meta API error: ${response.status}`)
  }
  return data
}

/** Published forms on the WhatsApp Business Account, newest name order. */
export async function listPublishedForms(args: { wabaId: string; accessToken: string }): Promise<PublishedForm[]> {
  const data = await graphGet<{ data?: { id?: string; name?: string; status?: string; categories?: string[] }[] }>(
    `${encodeURIComponent(args.wabaId)}/flows?fields=id,name,status,categories&limit=100`,
    args.accessToken,
  )
  return (data.data ?? [])
    .filter((f) => f.status === 'PUBLISHED' && typeof f.id === 'string')
    .map((f) => ({ id: f.id!, name: f.name || f.id!, categories: Array.isArray(f.categories) ? f.categories : [] }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export interface FormStart {
  /** First screen id, for flow_action "navigate". */
  screen: string | null
  /** True when the form gets its data from an endpoint ("data_exchange"). */
  dataExchange: boolean
}

/** Read the first screen and the data-endpoint flag out of a flow JSON. */
export function formStartFromJson(json: unknown): FormStart {
  const doc = (json && typeof json === 'object' ? json : {}) as {
    screens?: { id?: unknown }[]
    data_api_version?: unknown
    routing_model?: unknown
  }
  const first = Array.isArray(doc.screens) ? doc.screens[0] : undefined
  return {
    screen: typeof first?.id === 'string' ? first.id : null,
    dataExchange: typeof doc.data_api_version === 'string' && doc.data_api_version !== '',
  }
}

/**
 * Fetch the published flow JSON and read where the form starts. The
 * download link comes from Meta; it is followed only when it points at
 * a Meta host, since the token travels with Graph calls.
 */
export async function readFormStart(args: { flowId: string; accessToken: string }): Promise<FormStart> {
  const assets = await graphGet<{ data?: { asset_type?: string; download_url?: string }[] }>(
    `${encodeURIComponent(args.flowId)}/assets`,
    args.accessToken,
  )
  const asset = (assets.data ?? []).find((a) => a.asset_type === 'FLOW_JSON')
  if (!asset?.download_url || !isMetaMediaUrl(asset.download_url)) return { screen: null, dataExchange: false }
  const response = await fetch(asset.download_url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  if (!response.ok) return { screen: null, dataExchange: false }
  const text = await response.text()
  if (text.length > 1_000_000) return { screen: null, dataExchange: false }
  try {
    return formStartFromJson(JSON.parse(text))
  } catch {
    return { screen: null, dataExchange: false }
  }
}

export interface SendFormArgs {
  phoneNumberId: string
  accessToken: string
  /** Phone number or business-scoped user id. */
  to: string
  flowId: string
  flowToken: string
  body: string
  cta: string
  header?: string
  start: FormStart
}

/** The interactive message body for a form, ready for /messages. */
export function formMessagePayload(args: Omit<SendFormArgs, 'phoneNumberId' | 'accessToken'>): Record<string, unknown> {
  const parameters: Record<string, unknown> = {
    flow_message_version: '3',
    flow_token: args.flowToken,
    flow_id: args.flowId,
    flow_cta: args.cta,
  }
  if (args.start.dataExchange) {
    parameters.flow_action = 'data_exchange'
  } else {
    parameters.flow_action = 'navigate'
    if (args.start.screen) parameters.flow_action_payload = { screen: args.start.screen }
  }
  const interactive: Record<string, unknown> = {
    type: 'flow',
    body: { text: args.body },
    action: { name: 'flow', parameters },
  }
  if (args.header) interactive.header = { type: 'text', text: args.header }
  return { messaging_product: 'whatsapp', ...recipientFields(args.to), type: 'interactive', interactive }
}

export async function sendFormMessage(args: SendFormArgs): Promise<{ messageId: string }> {
  const { phoneNumberId, accessToken, ...rest } = args
  const response = await fetch(`${META_API_BASE}/${phoneNumberId}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(formMessagePayload(rest)),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS * 2),
  })
  const data = (await response.json().catch(() => null)) as {
    messages?: { id?: string }[]
    error?: { message?: string; error_data?: { details?: string } }
  } | null
  if (!response.ok || !data?.messages?.[0]?.id) {
    throw new Error(data?.error?.error_data?.details || data?.error?.message || `Meta API error: ${response.status}`)
  }
  return { messageId: data.messages[0].id }
}

/** Token we put on a form send, echoed back with the answers. */
export function newFormToken(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return `form_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`
}

export function isFormToken(value: unknown): value is string {
  return typeof value === 'string' && /^form_[a-f0-9]{32}$/.test(value)
}

/** "date_of_birth" / "dateOfBirth" -> "Date of birth". */
export function fieldLabel(key: string): string {
  const words = key
    .replace(/^screen_\d+_/i, '')
    .replace(/_\d+$/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : key
}

function valueText(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (Array.isArray(value)) return value.map(valueText).filter(Boolean).join(', ')
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

export interface FormReply {
  token: string | null
  answers: Record<string, unknown>
  fields: { label: string; value: string }[]
  /** What the inbox shows for the customer's message. */
  text: string
}

/** Turn Meta's nfm_reply.response_json into answers and a readable text. */
export function parseFormReply(responseJson: string | undefined | null, heading = 'Form answers'): FormReply {
  let parsed: Record<string, unknown> = {}
  try {
    const value = JSON.parse(responseJson ?? '{}')
    if (value && typeof value === 'object' && !Array.isArray(value)) parsed = value as Record<string, unknown>
  } catch {
    // keep empty
  }
  const { flow_token: token, ...answers } = parsed
  const fields = Object.entries(answers)
    .map(([key, value]) => ({ label: fieldLabel(key), value: valueText(value).slice(0, 500) }))
    .filter((f) => f.value !== '')
    .slice(0, 50)
  const text = [heading, ...fields.map((f) => `${f.label}: ${f.value}`)].join('\n').slice(0, 4000)
  return { token: typeof token === 'string' ? token : null, answers, fields, text }
}
