# Changelog

User-visible changes in StayLine by StayWise Consulting. When pulling an
update, check for **migration required** notes and apply the matching
SQL files from `supabase/migrations/` before restarting the app.

Versions follow [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

> **Migration required:** apply, in order, after deploying the code:
> `062_chat_media_private.sql`, `063_broadcast_scheduling.sql`,
> `064_welcome_email.sql`, `065_email_provider.sql`,
> `066_contact_consent.sql`, `067_business_hours.sql`.

### Added

- **New chat from the inbox.** The new chat button finds a contact or
  takes a new number (with country code) and opens the chat. A chat with
  no customer message yet asks for a template, as WhatsApp requires.
- **Business hours and away message.** Set opening hours per weekday and
  time zone in **Settings > Inbox**. Customers who write while you're
  closed get your away message, once per conversation every 12 hours.
- **Opt-out and opt-in.** A customer who replies STOP (or another
  opt-out word) is confirmed and skipped by every broadcast; START
  brings them back. Agents can mark a contact opted out from the inbox
  or contact page, the broadcast wizard shows how many will be skipped,
  and the words and replies are editable in **Settings > Inbox**. The
  public API exposes `opted_out` on contacts. Guide: `docs/opt-out.md`.
- **Email sender.** Invite, welcome, sign-up, password reset, magic
  link and email change emails in the StayLine design, sent through
  Microsoft 365 (Azure app) or Resend. New **Settings > Email** card
  with status and a test button. Guide: `docs/email-sender.md`.
- **Invite by email** from Team members, alongside the invite link.
- **Scheduled broadcasts** ("Schedule for later" in the wizard).
- **Built-in scheduler** for automation waits, flow timeouts and
  scheduled broadcasts, with no external cron needed on a server or
  Docker host.

### Changed

- Customer media is private; the app and Meta get short-lived links.
- Round-robin assignment now spreads conversations across online
  agents with the fewest open chats.
- StayWise Consulting branding throughout. API keys now start with
  `sl_live_` and webhook headers are `X-StayLine-Event`,
  `X-StayLine-Webhook-Id` and `X-StayLine-Signature`.

### Fixed

- Production build failing on a fresh install.
- Invite links falling back to an outside address when no app address
  is set; they are now refused until `NEXT_PUBLIC_SITE_URL` is set.
- Media downloads are limited to Meta's own media hosts.

## [0.9.0] — 2026-11-29

First StayLine release.

- StayLine brand, Laurel theme with Front Desk (light) and Night Audit
  (dark) modes, redesigned inbox and settings.
- AI guest summary, suggested replies and drafts in the guest's
  language; mood, intent and language chips above the chat.
- WhatsApp connection status card with live validation.
- Library security updates.
