# Email sender: your own address for every email

Out of the box, Supabase sends sign-up and password emails from its
shared test sender. It is limited to a few emails an hour, often lands
in spam, and shows a Supabase address. This guide moves every email
onto your own address through an email API, with branded templates.

Two providers are supported. Pick one:

| Provider | Best when | You need |
|---|---|---|
| **Microsoft 365** | Your company mail is on Outlook / Exchange | An Azure app registration with the Graph `Mail.Send` permission |
| **Resend** | You want a dedicated sending service | A Resend account and your domain verified there |

Every email goes through the same provider and the same templates:

| Email | Who triggers it |
|---|---|
| Confirm sign-up, reset password, magic link, change email, verification code, security notices | Supabase Auth, through the send-email hook (step 4) |
| Team invite (Settings, Team members) | The app |
| Welcome, once after the first sign-in | The app |
| Test email (Settings, Email) | The app |

## 1a. Microsoft 365: register an Azure app

1. Azure portal, **Microsoft Entra ID, App registrations, New
   registration**. Any name (for example "StayLine mail"), single
   tenant, no redirect URI.
2. **API permissions, Add a permission, Microsoft Graph, Application
   permissions, Mail.Send**. Then **Grant admin consent**.
3. **Certificates & secrets, New client secret**. Copy the secret
   *value* (not the ID); Azure shows it once.
4. From **Overview**, note the **Directory (tenant) ID** and
   **Application (client) ID**.
5. Pick the mailbox emails come from, for example
   `hello@your-domain.com`. It must be a real mailbox or shared
   mailbox in the same tenant.
6. Recommended: limit the app to that one mailbox with an Exchange
   application access policy, so the secret cannot send as anyone
   else:

   ```powershell
   New-ApplicationAccessPolicy -AppId <client-id> -PolicyScopeGroupId hello@your-domain.com -AccessRight RestrictAccess -Description "StayLine sender only"
   ```

## 1b. Resend: verify your domain and create a key

1. Resend, **Domains, Add domain**. Add the DNS records it lists (a
   DKIM `TXT` on `resend._domainkey`, an `MX` and SPF `TXT` on
   `send`). They live on subdomains, so your website and mailboxes are
   untouched. Press **Verify**; it can take minutes to hours.
2. **API Keys, Create**, with **Sending access** only, restricted to
   your domain. Copy it once.

## 2. Tell the app (the deployment default)

Add to `.env.local` (or your host's environment) and restart. Use the
block for your provider.

```env
# Microsoft 365
MS365_TENANT_ID=...
MS365_CLIENT_ID=...
MS365_CLIENT_SECRET=...
MS365_SENDER_EMAIL=hello@your-domain.com

# or Resend
RESEND_API_KEY=re_...
EMAIL_FROM=hello@your-domain.com

# Both
EMAIL_FROM_NAME=StayLine Support
EMAIL_REPLY_TO=support@your-domain.com     # optional
```

When both are set, Microsoft 365 is used. Set `EMAIL_PROVIDER=resend`
(or `ms365`) to choose explicitly. Never commit this file.

Apply migrations `064_welcome_email.sql` and `065_email_provider.sql`.

## 3. Check it from Settings

**Settings, Email** shows which sender is in use and whether it works.
Press **Send test email**: a test goes to your own login address and
the card turns to "Email is working" or shows the provider's error.

An account can also connect its **own** sender on that page (for
example a hotel that wants invites to come from its own mailbox). Its
secrets are stored encrypted and never shown again. Team invites from
that account then use it; sign-up and password emails always use the
deployment default from step 2, because sign-in is shared by every
account.

## 4. Send Supabase Auth emails through the same provider

Supabase dashboard, **Authentication, Hooks, Add hook, Send Email
hook**:

1. Type **HTTPS**, URL `https://<your app address>/api/auth/send-email-hook`
   (in local development, your ngrok address).
2. Press **Generate secret**, copy the `v1,whsec_...` value, and add it
   to the app's environment:

   ```env
   SEND_EMAIL_HOOK_SECRET=v1,whsec_...
   ```

3. Restart the app, then enable the hook.

From then on Supabase stops sending auth emails itself and hands each
one to the app, which renders the branded template and sends it
through your provider. If the app is unreachable or the provider
refuses, the person sees "could not send email" and can try again;
nothing is lost silently.

Also set **Authentication, URL Configuration, Site URL** and the
redirect list as described in [auth-emails.md](auth-emails.md), and
`NEXT_PUBLIC_SITE_URL` to the app's public address, so the logo and
links point at the right place.

### Without the hook (SMTP fallback, Resend only)

If you would rather not run the hook, Resend also works as plain SMTP:
**Authentication, Emails, SMTP Settings**, host `smtp.resend.com`,
port `465`, user `resend`, password your Resend key. Then paste the
templates from `supabase/templates/` under **Authentication, Emails,
Templates**:

| Template | Subject | File |
|---|---|---|
| Confirm signup | Confirm your email for StayLine | `confirmation.html` |
| Invite user | You're invited to StayLine | `invite.html` |
| Magic link | Your StayLine sign-in link | `magic_link.html` |
| Change email address | Confirm your new email for StayLine | `email_change.html` |
| Reset password | Reset your StayLine password | `recovery.html` |
| Reauthentication | Your StayLine verification code | `reauthentication.html` |

Raise **Authentication, Rate Limits, Emails sent per hour** to suit
your team; the default is set for the shared test sender. The files
are generated from `src/lib/email/auth-templates.ts`; after changing
copy there run `npm run email:templates`.

## Troubleshooting

| Message | Meaning |
|---|---|
| `AADSTS7000215: Invalid client secret` | The secret is wrong or you copied its ID instead of its value |
| `AADSTS700016: Application ... was not found` | Client ID or tenant ID is wrong |
| `Access is denied` (Graph) | `Mail.Send` application permission missing, admin consent not granted, or the access policy excludes the sender mailbox |
| `The domain is not verified` (Resend) | Resend has not seen the DNS records yet |
| `Invalid hook signature` in the app log | `SEND_EMAIL_HOOK_SECRET` does not match the hook's secret in Supabase |
