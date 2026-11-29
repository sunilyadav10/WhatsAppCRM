import { describe, expect, it } from 'vitest';

import { escapeHtml } from './layout';
import { teamInviteEmail, welcomeEmail } from './templates';

describe('teamInviteEmail', () => {
  const email = teamInviteEmail({
    inviteUrl: 'https://app.example.com/join/tok123',
    accountName: 'Grand Hotel',
    inviterName: 'Suneel Yadav',
    role: 'agent',
    expiresInDays: 7,
    baseUrl: 'https://app.example.com/',
  });

  it('names the team, inviter, role and link', () => {
    expect(email.subject).toContain('Grand Hotel');
    expect(email.html).toContain('Suneel Yadav');
    expect(email.html).toContain('as Agent');
    expect(email.html).toContain('href="https://app.example.com/join/tok123"');
    expect(email.html).toContain('7 days');
    expect(email.html).toContain('src="https://app.example.com/brand/laurel.png"');
    expect(email.text).toContain('Accept invite: https://app.example.com/join/tok123');
  });

  it('escapes names so they cannot inject markup', () => {
    const evil = teamInviteEmail({
      inviteUrl: 'https://app.example.com/join/x',
      accountName: '<script>alert(1)</script>',
      inviterName: '"><img src=x>',
      role: 'viewer',
      expiresInDays: 1,
    });
    expect(evil.html).not.toContain('<script>');
    expect(evil.html).not.toContain('<img src=x>');
    expect(evil.html).toContain(escapeHtml('<script>alert(1)</script>'));
    expect(evil.html).toContain('1 day');
  });

  it('falls back when the inviter has no name and there is no logo base', () => {
    const e = teamInviteEmail({
      inviteUrl: 'https://a.co/join/x',
      accountName: 'Team',
      role: 'admin',
      expiresInDays: 30,
    });
    expect(e.html).toContain('A teammate has invited you');
    expect(e.html).not.toContain('<img');
  });
});

describe('welcomeEmail', () => {
  it('greets by first name and links to the dashboard', () => {
    const e = welcomeEmail({
      name: 'Sara Lopez',
      dashboardUrl: 'https://app.example.com/dashboard',
    });
    expect(e.html).toContain('Welcome, Sara');
    expect(e.html).toContain('href="https://app.example.com/dashboard"');
  });

  it('uses a neutral heading without a name', () => {
    expect(welcomeEmail({ dashboardUrl: 'https://a.co/d' }).html).toContain(
      'Welcome to StayLine',
    );
  });
});
