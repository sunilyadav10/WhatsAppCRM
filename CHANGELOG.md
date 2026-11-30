# Changelog

User-visible changes in StayLine by StayWise Consulting. When pulling an
update, check for **migration required** notes and apply the matching
SQL files from `supabase/migrations/` before restarting the app.

Versions follow [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

> **Migration required:** apply, in order, after deploying the code:
> `062_chat_media_private.sql`, `063_broadcast_scheduling.sql`,
> `064_welcome_email.sql`, `065_email_provider.sql`,
> `066_contact_consent.sql`, `067_business_hours.sql`,
> `068_auto_assign_and_agent_report.sql`, `069_flow_ask_ai_node.sql`.

### Added

- **Write templates with AI.** In Settings, Templates, describe what a
  broadcast message is for and AI writes the body with numbered
  placeholders and sample values, following Meta's rules for the chosen
  category. It also picks Utility or Marketing to match the message, so
  Meta is less likely to re-categorise it. It only fills the form; you
  still review and submit.
- **Suggested tags and note.** In the inbox contact panel, AI suggests
  which of your existing tags fit the customer and a short note for
  their record. Click a tag to add it; the note goes into the note box
  for you to edit and save.
- **Translation.** Translate any customer message into your language
  from its hover menu, and turn your typed reply into the customer's
  language with the new translate button next to the composer. Nothing
  is sent until you press Send. If your draft is already in the
  customer's language, it tells you so instead of doing nothing.

- **Build with AI.** On the Automations and Flows pages, describe what
  you want in plain words and AI drafts it. Automations open unsaved and
  switched off in the editor; flows are saved as inactive drafts. Tags
  are matched by name to your existing tags, anything unclear is left
  blank for you to pick, and the usual checks run before it can be
  switched on.
- **Ask AI step in automations and flows.** AI can now act inside an
  automation or flow, using the account's AI settings and knowledge base:
  - *Write and send a reply*: AI writes the next WhatsApp message,
    following the step's instructions.
  - *Answer a question and save it*: nothing is sent. The answer (for
    example "yes" or "no" to "Is this a booking?") is saved as a
    variable for later messages, and a new **Saved answer** condition in
    automations (or a variable If / else in flows) branches on it.
  Needs AI switched on in Settings, AI Assistant. In flows, a failed AI
  call is logged and the flow carries on to the next node.

- **Ready-made library for General, Restaurant and Hotel businesses.**
  Templates, automations and flows are tagged by business type and by
  use (welcome, sales, booking, reservation, guest profile, support,
  feedback, offers), with filter chips in every picker.
  - **Settings > Templates > Start from library:** 21 WhatsApp templates
    written to pass Meta review, such as table booking reminders, room
    rate quotes, arrival confirmation the day before and post-stay
    feedback. Picking one fills the normal form to adjust and submit.
  - **Automations > Ready-made:** new restaurant (table request, menu
    and hours) and hotel (room enquiry, special request) starters. The
    gallery now stays one click away after your first automations.
  - **Flows > New flow:** table booking, room booking enquiry and guest
    profile flows that ask the questions and hand the chat to your team
    with every answer in the note.
  New industries are added in one place (`src/lib/library/tags.ts`).
- **Edit your WhatsApp business profile.** In **Settings > WhatsApp**,
  admins can change the photo, about line, category, description,
  address, email and websites customers see in WhatsApp, with a live
  preview and Meta's length limits shown as you type. Changing the photo
  needs `META_APP_ID` set on the server.
- **Auto-assign new chats.** In **Settings > Inbox**, switch on
  auto-assignment and a customer message in an open chat nobody owns
  goes to a teammate: someone online first, then whoever has the fewest
  open chats. Choose who takes part, and whether chats should wait when
  nobody is online. It stays off while AI auto-reply is on, because the
  AI hands chats over itself.
- **Team report.** A new **Reports** page shows, per teammate, chats
  assigned, open now, chats handled, messages sent, typical and slow
  first reply times and the share answered within your reply target,
  for today, 7, 30 or 90 days. Export it as CSV. Every assignment is
  now recorded, from the inbox, automations, the AI or the API.
- **Test run for automations.** From the automation editor, run the
  saved automation now for one contact (pick your own number) and see
  what each step did. Waits are skipped and the run shows in the
  history as "Test run".
- **Wait step: restart if triggered again.** A newer run for the same
  contact replaces one still waiting, so a follow-up goes out once.
- **Run history** shows trigger names in plain words and can be
  filtered by Done, Waiting and Failed.
- **Share your number.** **Settings > WhatsApp** now gives you a wa.me
  chat link with an optional ready-made message, a QR code to download
  for print and the front desk, and a floating chat button for your
  website (pick text, colour and side, then copy the code). Adds the
  `qrcode` package, which draws the QR code in the browser so the link
  never leaves the app.
- **Contact export.** Admins can download every contact as CSV from the
  Contacts page, with tags, opt-out state and custom fields. The first
  columns match the import format, so the file can be imported again.
  Cells that a spreadsheet would run as a formula are made safe.
- **Outside business hours** condition for automations, using the hours
  from **Settings > Inbox**.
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

### Security

- **Content Security Policy now enforced in production.** Browsers block
  scripts, frames and connections the app does not use. `next dev`
  keeps report-only mode. If something legitimate is blocked, rebuild
  with `CSP_REPORT_ONLY=1` and check the browser console. Self-hosted
  Supabase on a custom domain is allowed automatically from
  `NEXT_PUBLIC_SUPABASE_URL`.
- **Unguessable links for flow media and profile photos.** New uploads
  go into a random folder, so a file in these public buckets cannot be
  found from an account id and a time. Existing files keep their links.
- **Next.js usage telemetry off by default** for `npm run dev`, `build`
  and `start`, matching the Docker image. Set `ALLOW_NEXT_TELEMETRY=1`
  to opt in.

### Changed

- **Calmer inbox chat.** Replies no longer sit on a solid bright red.
  Your messages use a soft apricot tint (a muted wine tone in Night
  Audit), guest messages are white or slate, and the chat sits on a
  warm, subtle wallpaper. Time and ticks tuck into the corner of short
  messages, read ticks turn blue, the first message in a run gets a
  small tail, and messages in a run sit closer together. The date
  label stays visible while scrolling. Other colour themes follow the
  same pattern with their own accent.

- **Next.js 16 proxy.** The request guard moved from `src/middleware.ts`
  to `src/proxy.ts`, the name Next.js 16 expects. Behaviour is unchanged.
- Cleared all remaining lint warnings: unused imports removed, hook
  dependencies completed, and deliberate exceptions documented.

- **Meta Graph API v26.0.** All WhatsApp calls moved from v21.0, which
  Meta switches off on 21 January 2027. Set `META_GRAPH_API_VERSION` to
  try a newer version without a code change.

- **"Conversation assigned" automations now run.** The trigger was
  listed but never fired. It now fires whenever a conversation gets an
  assignee: from the inbox, AI take-over or hand-off, a flow, or an
  automation (which can't re-trigger itself).
- **"Time-based" trigger hidden.** It never had a runner, so it is no
  longer offered and can't be switched on. Use a scheduled broadcast to
  send at a set time.
- **Quick-start templates fixed.** Follow-up Reminder waits 23 hours and
  restarts on each new message, so it sends one nudge inside WhatsApp's
  24-hour window instead of one per message after it closes. Welcome
  Message no longer needs a tag before it can be turned on.

- **One away reply.** The "Out of Office" automation template is gone,
  because it duplicated the away message and could send customers two
  replies. Its card on Automations now opens **Settings > Inbox**, where
  business hours and the away message live.

- Customer media is private; the app and Meta get short-lived links.
- Round-robin assignment now spreads conversations across online
  agents with the fewest open chats.
- StayWise Consulting branding throughout. API keys now start with
  `sl_live_` and webhook headers are `X-StayLine-Event`,
  `X-StayLine-Webhook-Id` and `X-StayLine-Signature`.

### Fixed

- Inbox chat column no longer gets cramped in narrow windows or when the
  contact panel is open. The header, composer and AI summary bar now
  adapt to the width of the chat column itself, not the whole window.
- On screens narrower than 1280px the contact panel now opens as a
  slide-over from the header toggle instead of taking a third column, so
  the chat keeps enough room at 1024px. The conversation list is also a
  little narrower between 1024px and 1280px.
- `npm run dev` no longer deletes `AGENTS.md` (Next.js 16.4 removed
  files that held only its managed block).

- **Automation test run:** the window no longer spills past its edges.
  Steps show plain names with Done, Skipped or Failed, and technical
  ids sit behind "Technical details". Long unbroken text can no longer
  stretch any dialog wider than its frame.
- **AI auto-reply no longer goes quiet because of an unrelated keyword
  automation.** Before, any active keyword automation stopped the AI
  from answering every message. Now the AI only steps aside when the
  keyword is in the message (or a "new message" automation is on).
- **Automation editor:** the Active switch and Save button no longer
  hide under the app's top bar.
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
