<p align="center">
  <img src="./public/brand/laurel.png" alt="" width="88">
</p>

<h1 align="center">StayLine</h1>

<p align="center">
  WhatsApp CRM by <a href="https://staywiseconsulting.com">StayWise Consulting</a>.<br>
  Shared inbox, contacts, pipelines, broadcasts and automations on the official WhatsApp Business API.
</p>

---

StayLine is the WhatsApp CRM built and run by
[StayWise Consulting](https://staywiseconsulting.com). It works for any
business out of the box, and a hotel edition (Opera Cloud through
OHIP) builds on the same core.

## What's inside

- **Shared inbox** on the official WhatsApp Business API: several
  agents on one number, assignment, status, notes, mood, intent and
  language chips, and an AI summary of each guest.
- **Contacts, tags and custom fields**, CSV import and deduplication.
- **Sales pipelines** (Kanban) with deals linked to conversations.
- **Broadcasts** with Meta-approved templates, scheduling, delivery and
  read tracking, and per-recipient personalisation.
- **No-code automations and flows**: triggers on inbound messages, new
  contacts, keywords or schedule, with branches, waits, tags and
  webhooks. A built-in scheduler runs timed steps without extra setup.
- **AI assistant**: summaries, suggested replies and drafts in the
  guest's language, plus an optional auto-reply bot with a knowledge
  base and clean human handoff. Bring your own OpenAI-compatible key.
- **Email**: branded invite, welcome, sign-up and password emails
  through Microsoft 365 or Resend, with a status card in Settings.
- **Team accounts** with roles (owner, admin, agent, viewer), invites
  by link or email, and ownership transfer.
- **Public REST API** (`/api/v1`) with scoped, revocable keys, outbound
  webhooks, and an MCP server for AI assistants.
- **Security**: tokens encrypted with AES-256-GCM, row-level security
  on every table, signed webhooks, private media with short-lived
  links, rate limiting.

## Run it locally

```bash
git clone https://github.com/sunilyadav10/WhatsAppCRM.git
cd WhatsAppCRM
npm install
cp .env.local.example .env.local   # fill in Supabase, Meta and email values
npm run dev
```

Open <http://localhost:3000>. Apply the SQL files in
`supabase/migrations/` to your Supabase project, in order, first.

The interface ships in English, Spanish, Brazilian Portuguese and
Korean. Set `NEXT_PUBLIC_APP_LOCALE` to `en`, `es`, `pt` or `ko`.

Prefer containers? See [docs/docker.md](./docs/docker.md).

## Guides

- [Email sender](./docs/email-sender.md): Microsoft 365 or Resend, the
  Settings card, and the Supabase send-email hook.
- [Auth emails](./docs/auth-emails.md): what Supabase must allow so
  confirmation and reset links return to your own address.
- [WhatsApp connection troubleshooting](./docs/whatsapp-connection-troubleshooting.md)
- [Several WhatsApp Business Accounts on one deployment](./docs/multi-waba.md)
- [Public API](./docs/public-api.md) and [MCP server](./docs/mcp.md)
- [Docker](./docs/docker.md)

## Stack

- **App**: Next.js 16 (App Router), React 19, TypeScript, Tailwind v4.
- **Data**: Supabase (Postgres, Auth, Storage, RLS).
- **WhatsApp**: Meta Cloud API (official WhatsApp Business API).
- **Email**: Microsoft Graph or Resend.

## Support

StayWise Consulting, [staywiseconsulting.com](https://staywiseconsulting.com),
[support@staywiseconsulting.com](mailto:support@staywiseconsulting.com).
Security reports: see [SECURITY.md](./.github/SECURITY.md).

## License

Released under the [MIT License](./LICENSE). StayLine is built on an
MIT-licensed open-source base; the original copyright notice is kept
in the LICENSE file as that licence requires.
