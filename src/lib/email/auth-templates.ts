// ============================================================
// Supabase Auth email templates, generated from the shared layout.
//
// Supabase sends these itself (sign-up confirmation, password reset,
// magic link, email change, invite, reauthentication). They are
// committed as plain HTML in supabase/templates/ so they can be pasted
// into Dashboard > Authentication > Email Templates, or referenced from
// supabase/config.toml for local stacks. A test keeps the committed
// files in step with this source; regenerate with
// `npm run email:templates`.
//
// Placeholders are Supabase's Go-template syntax and must reach the
// HTML untouched, hence `rawHtml`. Copy here is plain text only, so
// skipping escaping is safe.
// ============================================================

import { BRAND } from '@/lib/brand';
import { renderEmailHtml, type EmailLayoutInput } from './layout';

export interface AuthTemplate {
  /** File name under supabase/templates/. */
  file: string;
  /** Subject to paste into the Supabase dashboard. */
  subject: string;
  /** Dashboard section name, for the setup guide. */
  dashboardName: string;
  layout: EmailLayoutInput;
}

const LOGO = `{{ .SiteURL }}${BRAND.logoSrc}`;

const IGNORE = `Didn't ask for this? You can ignore this email. Nothing changes until the link is used.`;

export const AUTH_TEMPLATES: readonly AuthTemplate[] = [
  {
    file: 'confirmation.html',
    dashboardName: 'Confirm signup',
    subject: `Confirm your email for ${BRAND.name}`,
    layout: {
      preheader: `One click to finish creating your ${BRAND.name} account.`,
      heading: 'Confirm your email',
      paragraphs: [
        `Thanks for signing up to ${BRAND.name}. Confirm that {{ .Email }} is your email address and your account will be ready to use.`,
        'If a teammate invited you, you will go straight to the invitation once your email is confirmed. The link works once.',
      ],
      button: { label: 'Confirm email', url: '{{ .ConfirmationURL }}' },
      footnote: IGNORE,
    },
  },
  {
    file: 'invite.html',
    dashboardName: 'Invite user',
    subject: `You're invited to ${BRAND.name}`,
    layout: {
      preheader: `You have been invited to ${BRAND.name}.`,
      heading: `You're invited to ${BRAND.name}`,
      paragraphs: [
        `You have been invited to create an account on ${BRAND.name}. Accept the invite to set your password and get started.`,
      ],
      button: { label: 'Accept invite', url: '{{ .ConfirmationURL }}' },
      footnote: IGNORE,
    },
  },
  {
    file: 'magic_link.html',
    dashboardName: 'Magic link',
    subject: `Your ${BRAND.name} sign-in link`,
    layout: {
      preheader: 'Your one-time sign-in link. It expires soon.',
      heading: 'Sign in to your account',
      paragraphs: [
        'Use the button below to sign in. The link works once and expires shortly.',
      ],
      button: { label: 'Sign in', url: '{{ .ConfirmationURL }}' },
      footnote: IGNORE,
    },
  },
  {
    file: 'recovery.html',
    dashboardName: 'Reset password',
    subject: `Reset your ${BRAND.name} password`,
    layout: {
      preheader: 'Choose a new password for your account.',
      heading: 'Reset your password',
      paragraphs: [
        'We received a request to reset the password for your account. Choose a new one with the button below. The link works once and expires within an hour.',
      ],
      button: { label: 'Choose a new password', url: '{{ .ConfirmationURL }}' },
      footnote: `Didn't ask for this? You can ignore this email. Your password stays the same.`,
    },
  },
  {
    file: 'email_change.html',
    dashboardName: 'Change email address',
    subject: `Confirm your new email for ${BRAND.name}`,
    layout: {
      preheader: 'Confirm the change to your sign-in email.',
      heading: 'Confirm your new email',
      paragraphs: [
        'You asked to change the email on your account from {{ .Email }} to {{ .NewEmail }}. Confirm the change with the button below.',
      ],
      button: { label: 'Confirm new email', url: '{{ .ConfirmationURL }}' },
      footnote: `Didn't ask for this? Ignore this email and your sign-in email stays the same. If you think someone else has access to your account, reset your password.`,
    },
  },
  {
    file: 'reauthentication.html',
    dashboardName: 'Reauthentication',
    subject: `Your ${BRAND.name} verification code`,
    layout: {
      preheader: 'Your verification code is inside.',
      heading: 'Confirm it is you',
      paragraphs: [
        'Enter this code to confirm the change you are making. It expires shortly.',
      ],
      code: '{{ .Token }}',
      footnote: `Didn't ask for this? Someone may be trying to change your account. Reset your password to be safe.`,
    },
  },
];

export function renderAuthTemplate(template: AuthTemplate): string {
  return renderEmailHtml({ ...template.layout, logoUrl: LOGO, rawHtml: true });
}
