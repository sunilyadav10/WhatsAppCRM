// ============================================================
// Emails the app sends itself (through Resend, see send.ts).
//
// Auth emails (confirm sign-up, reset password, magic link, email
// change, Supabase-side invite) are sent by Supabase Auth, not by
// this code; their templates live in auth-templates.ts.
// ============================================================

import { BRAND } from '@/lib/brand';
import { renderEmailHtml, renderEmailText, type EmailLayoutInput } from './layout';

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

function render(subject: string, layout: EmailLayoutInput): RenderedEmail {
  return { subject, html: renderEmailHtml(layout), text: renderEmailText(layout) };
}

/** Absolute logo URL for a given site base, or null without one. */
export function logoUrlFor(baseUrl: string | null | undefined): string | null {
  if (!baseUrl) return null;
  return `${baseUrl.replace(/\/+$/, '')}${BRAND.logoSrc}`;
}

const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  agent: 'Agent',
  viewer: 'Viewer',
};

const ROLE_SUMMARY: Record<string, string> = {
  admin: 'manage the team and every setting',
  agent: 'reply to customers and work on contacts and deals',
  viewer: 'see conversations and reports without changing anything',
};

export interface TeamInviteInput {
  inviteUrl: string;
  accountName: string;
  inviterName?: string | null;
  role: string;
  expiresInDays: number;
  baseUrl?: string | null;
  /** Address the invite was sent to, so the invitee signs up with it. */
  recipientEmail?: string | null;
}

export function teamInviteEmail(input: TeamInviteInput): RenderedEmail {
  const role = ROLE_LABELS[input.role] ?? input.role;
  const summary = ROLE_SUMMARY[input.role];
  const who = input.inviterName?.trim() || 'A teammate';
  const days = input.expiresInDays === 1 ? '1 day' : `${input.expiresInDays} days`;
  const signUpWith = input.recipientEmail
    ? ` If you are new to ${BRAND.name}, create your login with ${input.recipientEmail} and confirm it when we email you.`
    : ` If you are new to ${BRAND.name}, you will create a login and confirm your email first.`;
  return render(`${who} invited you to join ${input.accountName} on ${BRAND.name}`, {
    preheader: `Join ${input.accountName} as ${role}. The link works for ${days}.`,
    heading: `Join ${input.accountName} on ${BRAND.name}`,
    paragraphs: [
      `${who} has invited you to the ${input.accountName} team on ${BRAND.name} as ${role}${summary ? `, so you can ${summary}` : ''}.`,
      `Accept the invite to get started.${signUpWith} Already have a login? Just sign in.`,
      `The link works once and expires in ${days}.`,
    ],
    button: { label: 'Accept invite', url: input.inviteUrl },
    footnote: `Not expecting this? You can ignore this email and nothing will change.`,
    logoUrl: logoUrlFor(input.baseUrl),
  });
}

export interface WelcomeInput {
  name?: string | null;
  dashboardUrl: string;
  baseUrl?: string | null;
}

export function welcomeEmail(input: WelcomeInput): RenderedEmail {
  const first = input.name?.trim().split(/\s+/)[0];
  return render(`Welcome to ${BRAND.name}`, {
    preheader: `Your ${BRAND.name} account is ready. Here is where to start.`,
    heading: first ? `Welcome, ${first}` : `Welcome to ${BRAND.name}`,
    paragraphs: [
      `Your account is ready. ${BRAND.name} keeps every WhatsApp conversation, contact and campaign in one shared inbox for your team.`,
      `Three things to do first: connect your WhatsApp number in Settings, invite your teammates, and import your contacts.`,
    ],
    button: { label: `Open ${BRAND.name}`, url: input.dashboardUrl },
    footnote: `Questions? Just reply to this email and a person at ${BRAND.ownerFull} will help.`,
    logoUrl: logoUrlFor(input.baseUrl),
  });
}

export function testEmail(input: { providerLabel: string; baseUrl?: string | null }): RenderedEmail {
  return render(`${BRAND.name} test email`, {
    preheader: `Your email sender is working.`,
    heading: 'Your email sender is working',
    paragraphs: [
      `This test was sent through ${input.providerLabel}. Team invites and account emails from ${BRAND.name} will arrive like this one.`,
    ],
    footnote: `You received this because someone pressed "Send test email" in ${BRAND.name} Settings.`,
    logoUrl: logoUrlFor(input.baseUrl),
  });
}
