# Email sender: your own domain for every email

Out of the box, Supabase sends sign-up and password emails from its
shared test sender. That sender is rate limited to a handful of emails
an hour, lands in spam often, and shows a Supabase address to your
users. This guide moves every email onto your own domain through
[Resend](https://resend.com), with branded templates.

Two kinds of email go out, and both end up on the same sender:

| Email | Sent by | Template |
|---|---|---|
| Confirm sign-up | Supabase Auth (SMTP) | `supabase/templates/confirmation.html` |
| Reset password | Supabase Auth (SMTP) | `supabase/templates/recovery.html` |
| Magic link | Supabase Auth (SMTP) | `supabase/templates/magic_link.html` |
| Change email address | Supabase Auth (SMTP) | `supabase/templates/email_change.html` |
| Invite user (Supabase dashboard) | Supabase Auth (SMTP) | `supabase/templates/invite.html` |
| Verification code | Supabase Auth (SMTP) | `supabase/templates/reauthentication.html` |
| Team invite (Settings, Members) | The app (Resend API) | `src/lib/email/templates.ts` |
| Welcome, once after first sign-in | The app (Resend API) | `src/lib/email/templates.ts` |

## 1. Verify your domain in Resend

1. In Resend, open **Domains** and add your domain (for example
   `staywiseconsulting.com`). Pick the region closest to your users.
2. Resend lists four DNS records: a DKIM `TXT` on
   `resend._domainkey`, an `MX` and an SPF `TXT` on `send`, and
   (optionally) a tracking `CNAME`. Add them at your DNS provider
   exactly as shown. They live on subdomains, so they do not touch
   your existing website or mailbox records.
3. Press **Verify** in Resend. DNS can take from a few minutes to a
   few hours. The domain shows **Verified** when it is ready.

## 2. Create a sending key

In Resend, open **API Keys**, create a key with **Sending access**
only, restricted to your domain. Copy it once; Resend will not show it
again. Keep it out of chat and out of git.

## 3. Point Supabase Auth at Resend (SMTP)

Supabase dashboard, **Authentication, Emails, SMTP Settings**, turn on
**Custom SMTP**:

| Field | Value |
|---|---|
| Sender email | `no-reply@your-domain.com` |
| Sender name | `StayLine` |
| Host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | the Resend API key from step 2 |

Then open **Authentication, Rate Limits** and raise **Emails sent per
hour** from the default to something that fits your team (100 is a
sensible start). The default is set for the shared test sender.

## 4. Paste the branded templates

Supabase dashboard, **Authentication, Emails, Templates**. For each
template below, set the subject and paste the whole HTML file as the
body:

| Template | Subject | File |
|---|---|---|
| Confirm signup | Confirm your email for StayLine | `confirmation.html` |
| Invite user | You're invited to StayLine | `invite.html` |
| Magic link | Your StayLine sign-in link | `magic_link.html` |
| Change email address | Confirm your new email for StayLine | `email_change.html` |
| Reset password | Reset your StayLine password | `recovery.html` |
| Reauthentication | Your StayLine verification code | `reauthentication.html` |

The templates load the logo from `{{ .SiteURL }}/brand/laurel.png`,
so set **Authentication, URL Configuration, Site URL** to the address
the app is served on (see [auth-emails.md](auth-emails.md)). If the
logo cannot load, the email still reads correctly with the product
name beside it.

The files are generated from `src/lib/email/auth-templates.ts`. After
changing copy or branding there, run `npm run email:templates` and
paste the updated files again.

## 5. Let the app send its own emails

Add to `.env.local` (or your host's environment) and restart the app:

```env
RESEND_API_KEY=re_...
EMAIL_FROM=StayLine <no-reply@your-domain.com>
EMAIL_REPLY_TO=support@your-domain.com
```

`EMAIL_REPLY_TO` is optional. The welcome email also needs
`SUPABASE_SERVICE_ROLE_KEY`, which the scheduler already uses.

Apply migration `064_welcome_email.sql`. It adds the "welcome sent"
marker and marks everyone who already exists as welcomed, so only new
sign-ups get the welcome email.

With these set:

- **Invite member** has an optional email field. Fill it in and the
  invite goes out by email as well as giving you the link. If the send
  fails, the dialog says so and the link still works.
- New people get one welcome email after their first sign-in link.

Without them, nothing breaks: invites are link only, and no welcome
email is sent.

## Checking it works

1. Request a password reset for your own address. The email should
   come from your domain with the StayLine design.
2. Invite yourself on a second address from Settings, Members.
3. In Resend, **Emails** lists every message with its delivery status.
   A message stuck at "bounced" or missing usually means the domain is
   not verified yet or the key is restricted to a different domain.
