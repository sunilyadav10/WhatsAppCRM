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

export interface TeamInviteInput {
  inviteUrl: string;
  accountName: string;
  inviterName?: string | null;
  role: string;
  expiresInDays: number;
  baseUrl?: string | null;
}

export function teamInviteEmail(input: TeamInviteInput): RenderedEmail {
  const role = ROLE_LABELS[input.role] ?? input.role;
  const who = input.inviterName?.trim() || 'A teammate';
  const days = input.expiresInDays === 1 ? '1 day' : `${input.expiresInDays} days`;
  return render(`You're invited to join ${input.accountName} on ${BRAND.name}`, {
    preheader: `${who} invited you to ${input.accountName} as ${role}.`,
    heading: `Join ${input.accountName} on ${BRAND.name}`,
    paragraphs: [
      `${who} has invited you to work with the ${input.accountName} team on ${BRAND.name}, as ${role}.`,
      `Accept the invite to create your login, or sign in if you already have one. The link works for ${days} and can be used once.`,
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
