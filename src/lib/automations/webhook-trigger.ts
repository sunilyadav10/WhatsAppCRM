/**
 * Incoming webhook trigger (`webhook_received`). Each such automation
 * has its own secret URL, /api/automations/hooks/<token>. A form, shop
 * or booking system posts JSON there; we find or create the contact by
 * phone and run the automation with the posted fields as variables,
 * used in steps as {{ vars.<key> }}.
 */

export const WEBHOOK_PATH = '/api/automations/hooks/';
export const MAX_WEBHOOK_BODY_BYTES = 64 * 1024;
const MAX_VARS = 50;
const MAX_VALUE = 1000;

/** 32 random hex characters. Works in the browser and on the server. */
export function newWebhookToken(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function isWebhookToken(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{32,64}$/.test(value);
}

export function webhookUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}${WEBHOOK_PATH}${token}`;
}

function cleanKey(key: string): string {
  return key
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

function primitive(value: unknown): string | null {
  if (typeof value === 'string') return value.slice(0, MAX_VALUE);
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return null;
}

/**
 * Posted fields as variables: top-level values and one level of nesting
 * ({"order": {"id": 7}} becomes order_id). Keys are lower-cased to
 * letters, digits and underscores. At most 50 variables.
 */
export function webhookVars(body: Record<string, unknown>): Record<string, string> {
  const vars: Record<string, string> = {};
  const put = (key: string, value: unknown) => {
    if (Object.keys(vars).length >= MAX_VARS) return;
    const k = cleanKey(key);
    const v = primitive(value);
    if (k && v !== null && !(k in vars)) vars[k] = v;
  };
  for (const [key, value] of Object.entries(body)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [inner, innerValue] of Object.entries(value as Record<string, unknown>)) {
        put(`${key}_${inner}`, innerValue);
      }
    } else {
      put(key, value);
    }
  }
  return vars;
}

export interface WebhookContactInput {
  phone: string;
  name?: string;
  email?: string;
}

const PHONE_KEYS = ['phone', 'whatsapp', 'mobile', 'phone_number', 'wa_number'];

/** The contact the posted data is about. Phone is required (with + and country code). */
export function webhookContact(body: Record<string, unknown>): WebhookContactInput | null {
  const sources: Record<string, unknown>[] = [body];
  for (const nested of ['contact', 'customer', 'guest']) {
    const v = body[nested];
    if (v && typeof v === 'object' && !Array.isArray(v)) sources.push(v as Record<string, unknown>);
  }
  let phone = '';
  let name = '';
  let email = '';
  for (const src of sources) {
    for (const key of PHONE_KEYS) {
      if (!phone && (typeof src[key] === 'string' || typeof src[key] === 'number')) phone = String(src[key]).trim();
    }
    if (!name && typeof src.name === 'string') name = src.name.trim();
    if (!name && typeof src.first_name === 'string') {
      name = [src.first_name, typeof src.last_name === 'string' ? src.last_name : ''].join(' ').trim();
    }
    if (!email && typeof src.email === 'string') email = src.email.trim();
  }
  if (!phone) return null;
  return {
    phone,
    name: name ? name.slice(0, 200) : undefined,
    email: email ? email.slice(0, 200) : undefined,
  };
}
