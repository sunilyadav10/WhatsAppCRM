# Opt-out and opt-in

WhatsApp requires that customers can stop marketing messages. StayLine
handles this for you.

## What the customer does

They send one of the opt-out words as the whole message, for example
`STOP`, `UNSUBSCRIBE` or `BAJA`. StayLine replies with a short
confirmation and stops all broadcasts to them. Sending `START` (or
another opt-in word) subscribes them again, with a confirmation.

Only a message that is just the word counts. "Please stop by the front
desk" does not opt anyone out. `CANCEL` is deliberately not on the list,
because guests use it about bookings.

A keyword message is not passed to flows, automations or the AI
assistant. The conversation itself stays open: agents can still reply,
because WhatsApp allows service replies to a customer who opted out of
marketing.

## What agents see

- The inbox contact panel and the contact page show **Receives
  broadcasts** or **Opted out of broadcasts**, with the date and how it
  happened (keyword, agent, API, import).
- Agents can record a choice the customer made elsewhere, for example on
  a call, with **Mark opted out** or **Resubscribe**.
- The broadcast wizard shows how many people in the chosen audience are
  opted out and will be skipped.

## Where it is enforced

Every way of sending a broadcast skips opted-out contacts: the wizard,
scheduled broadcasts, the public API and the MCP server. Their recipient
row is kept and marked failed with the reason "Opted out", so reports
show exactly who was skipped and why. The database enforces this too
(migration `066_contact_consent.sql`), so a new sending path can't
forget it.

## Settings

**Settings > Inbox > Opt-out keywords** (admins):

- Switch keyword handling off if another system manages opt-outs.
- Edit the opt-out and opt-in word lists (up to 30 each).
- Write your own confirmation replies, or leave them blank to use the
  defaults.

## Public API

Contacts include `opted_out` and `opted_out_at`. Send
`PATCH /api/v1/contacts/{id}` with `{"opted_out": true}` or `false` to
record a change. `POST /api/v1/broadcasts` reports skipped contacts as
`opted_out`. See [public-api.md](public-api.md).
