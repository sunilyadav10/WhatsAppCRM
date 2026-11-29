// ============================================================
// Supabase Auth "Send Email" hook.
//
// With the hook switched on, Supabase stops sending auth emails itself
// and POSTs each one here instead; we render the branded template and
// send it through the deployment's email provider (Microsoft 365 or
// Resend), so sign-up, password reset, magic link and email change all
// use the same API sender as the rest of the app.
//
// Requests are signed with the Standard Webhooks scheme. The secret is
// the "v1,whsec_..." value Supabase shows when the hook is created,
// stored as SEND_EMAIL_HOOK_SECRET.
// ============================================================

import { createHmac, timingSafeEqual } from 'node:crypto';

import { AUTH_TEMPLATES, type AuthTemplate } from './auth-templates';
import { renderEmailHtml, renderEmailText, type EmailLayoutInput } from './layout';
import { logoUrlFor, type RenderedEmail } from './templates';
import { BRAND } from '@/lib/brand';

const TOLERANCE_SECONDS = 5 * 60;

/**
 * Verify a Standard Webhooks signature. Returns false on any problem:
 * missing headers, stale timestamp, bad secret or no matching v1 sig.
 */
export function verifyHookSignature(
  body: string,
  headers: Headers,
  secret: string | undefined,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): boolean {
  if (!secret) return false;
  const id = headers.get('webhook-id');
  const ts = headers.get('webhook-timestamp');
  const sigHeader = headers.get('webhook-signature');
  if (!id || !ts || !sigHeader) return false;

  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum) || Math.abs(nowSeconds - tsNum) > TOLERANCE_SECONDS) return false;

  const raw = secret.trim().replace(/^v1,/, '').replace(/^whsec_/, '');
  let key: Buffer;
  try {
    key = Buffer.from(raw, 'base64');
  } catch {
    return false;
  }
  if (key.length === 0) return false;

  const expected = createHmac('sha256', key).update(`${id}.${ts}.${body}`).digest();
  for (const part of sigHeader.split(' ')) {
    const [version, sig] = part.split(',');
    if (version !== 'v1' || !sig) continue;
    let given: Buffer;
    try {
      given = Buffer.from(sig, 'base64');
    } catch {
      continue;
    }
    if (given.length === expected.length && timingSafeEqual(given, expected)) return true;
  }
  return false;
}

export interface HookUser {
  id?: string;
  email?: string;
  new_email?: string;
  user_metadata?: Record<string, unknown>;
}

export interface HookEmailData {
  token?: string;
  token_hash?: string;
  redirect_to?: string;
  email_action_type?: string;
  site_url?: string;
  token_new?: string;
  token_hash_new?: string;
  old_email?: string;
}

export interface HookPayload {
  user?: HookUser;
  email_data?: HookEmailData;
}

/** One email to send: who to and what. */
export interface PlannedAuthEmail {
  to: string;
  email: RenderedEmail;
}

const TEMPLATE_FOR: Record<string, string> = {
  signup: 'confirmation.html',
  invite: 'invite.html',
  magiclink: 'magic_link.html',
  email: 'magic_link.html',
  recovery: 'recovery.html',
  email_change: 'email_change.html',
  reauthentication: 'reauthentication.html',
};

// Supabase's /verify endpoint wants these type names.
const VERIFY_TYPE: Record<string, string> = {
  signup: 'signup',
  invite: 'invite',
  magiclink: 'magiclink',
  email: 'magiclink',
  recovery: 'recovery',
  email_change: 'email_change',
};

const NOTICES: Record<string, { subject: string; heading: string; body: string }> = {
  password_changed_notification: {
    subject: `Your ${BRAND.name} password was changed`,
    heading: 'Your password was changed',
    body: 'The password on your account was just changed.',
  },
  email_changed_notification: {
    subject: `Your ${BRAND.name} sign-in email was changed`,
    heading: 'Your sign-in email was changed',
    body: 'The email address you sign in with was just changed.',
  },
  identity_linked_notification: {
    subject: `A sign-in method was added to your ${BRAND.name} account`,
    heading: 'A sign-in method was added',
    body: 'A new way to sign in was just linked to your account.',
  },
  identity_unlinked_notification: {
    subject: `A sign-in method was removed from your ${BRAND.name} account`,
    heading: 'A sign-in method was removed',
    body: 'A way to sign in was just removed from your account.',
  },
  mfa_factor_enrolled_notification: {
    subject: `Two-step verification was added to your ${BRAND.name} account`,
    heading: 'Two-step verification was added',
    body: 'A two-step verification method was just added to your account.',
  },
  mfa_factor_unenrolled_notification: {
    subject: `Two-step verification was removed from your ${BRAND.name} account`,
    heading: 'Two-step verification was removed',
    body: 'A two-step verification method was just removed from your account.',
  },
};

export function verifyUrl(
  supabaseUrl: string,
  tokenHash: string,
  actionType: string,
  redirectTo: string,
): string {
  const base = supabaseUrl.replace(/\/+$/, '');
  const params = new URLSearchParams({
    token: tokenHash,
    type: VERIFY_TYPE[actionType] ?? actionType,
  });
  if (redirectTo) params.set('redirect_to', redirectTo);
  return `${base}/auth/v1/verify?${params.toString()}`;
}

function fill(text: string, vars: Record<string, string>): string {
  return text.replace(/\{\{\s*\.(\w+)\s*\}\}/g, (_, k: string) => vars[k] ?? '');
}

function renderFromTemplate(
  template: AuthTemplate,
  vars: Record<string, string>,
  logoUrl: string | null,
): RenderedEmail {
  const l = template.layout;
  const layout: EmailLayoutInput = {
    preheader: fill(l.preheader, vars),
    heading: fill(l.heading, vars),
    paragraphs: l.paragraphs.map((p) => fill(p, vars)),
    button: l.button ? { label: l.button.label, url: fill(l.button.url, vars) } : undefined,
    code: l.code ? fill(l.code, vars) : undefined,
    footnote: l.footnote ? fill(l.footnote, vars) : undefined,
    logoUrl,
  };
  return {
    subject: fill(template.subject, vars),
    html: renderEmailHtml(layout),
    text: renderEmailText(layout),
  };
}

/**
 * Turn a hook payload into the emails to send. Throws on a payload it
 * cannot handle, so the route answers with an error Supabase surfaces.
 */
export function planAuthEmails(
  payload: HookPayload,
  opts: { supabaseUrl: string; appUrl: string | null },
): PlannedAuthEmail[] {
  const user = payload.user ?? {};
  const data = payload.email_data ?? {};
  const action = data.email_action_type ?? '';
  const logo = logoUrlFor(opts.appUrl);
  const redirectTo = data.redirect_to || opts.appUrl || data.site_url || '';

  const notice = NOTICES[action];
  if (notice) {
    if (!user.email) throw new Error('Hook payload has no email address');
    const layout: EmailLayoutInput = {
      preheader: notice.body,
      heading: notice.heading,
      paragraphs: [notice.body],
      footnote: `Wasn't you? Reset your password straight away and contact your ${BRAND.name} admin.`,
      logoUrl: logo,
    };
    return [{ to: user.email, email: { subject: notice.subject, html: renderEmailHtml(layout), text: renderEmailText(layout) } }];
  }

  const file = TEMPLATE_FOR[action];
  const template = file ? AUTH_TEMPLATES.find((t) => t.file === file) : undefined;
  if (!template) throw new Error(`Unsupported email type: ${action || '(none)'}`);

  const base = {
    Email: user.email ?? '',
    NewEmail: user.new_email ?? '',
    SiteURL: opts.appUrl ?? '',
  };

  if (action === 'email_change') {
    // Field names are reversed upstream for backward compatibility:
    // token_hash_new goes with the CURRENT address, token_hash with the
    // NEW one. With secure email change off, only the new address gets
    // an email.
    const out: PlannedAuthEmail[] = [];
    if (user.email && data.token_hash_new) {
      out.push({
        to: user.email,
        email: renderFromTemplate(template, {
          ...base,
          ConfirmationURL: verifyUrl(opts.supabaseUrl, data.token_hash_new, action, redirectTo),
          Token: data.token ?? '',
        }, logo),
      });
    }
    const newAddress = user.new_email;
    if (newAddress && data.token_hash) {
      out.push({
        to: newAddress,
        email: renderFromTemplate(template, {
          ...base,
          ConfirmationURL: verifyUrl(opts.supabaseUrl, data.token_hash, action, redirectTo),
          Token: data.token_new || data.token || '',
        }, logo),
      });
    }
    if (out.length === 0) throw new Error('Email change payload has no usable token');
    return out;
  }

  if (!user.email) throw new Error('Hook payload has no email address');
  if (action === 'reauthentication') {
    if (!data.token) throw new Error('Reauthentication payload has no code');
    return [{ to: user.email, email: renderFromTemplate(template, { ...base, Token: data.token }, logo) }];
  }
  if (!data.token_hash) throw new Error('Hook payload has no token');
  return [{
    to: user.email,
    email: renderFromTemplate(template, {
      ...base,
      ConfirmationURL: verifyUrl(opts.supabaseUrl, data.token_hash, action, redirectTo),
      Token: data.token ?? '',
    }, logo),
  }];
}
