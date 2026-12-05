# Hosting StayLine on Firebase App Hosting

Firebase App Hosting builds the app from GitHub and runs it as a Next.js
server on Cloud Run. Settings live in [`apphosting.yaml`](../apphosting.yaml);
secrets live in Google Cloud Secret Manager and are only referenced there.

## 1. Before you start

- A Firebase project on the **Blaze** (pay as you go) plan. App Hosting does
  not run on the free Spark plan. Set a budget alert in Google Cloud Billing.
- Region: **europe-west4** (Netherlands). London (europe-west2) is not an App
  Hosting region; europe-west4 is the closest to the Supabase project in
  eu-west-2.
- Firebase CLI on your PC: `npm install -g firebase-tools`, then `firebase login`.

## 2. Create the backend

Firebase console > Build > App Hosting > Get started:

1. Region `europe-west4`.
2. Connect GitHub, repository `sunilyadav10/WhatsAppCRM`, root directory `/`,
   live branch `main`. Every merge to `main` then deploys automatically.
3. Backend name, for example `stayline`. Its default address is
   `https://stayline--<project-id>.europe-west4.hosted.app`.

The first rollout fails until the secrets below exist. That is expected.

## 3. Secrets

Run each command from the repository folder and type the value at the prompt.
Never paste a value into chat, a file or a commit. Copy values from the PC
`.env.local` unless the line says otherwise.

| Secret | Value |
|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase > Project settings > API keys. Rotate it here first if it was ever shared. |
| `ENCRYPTION_KEY` | **The same value as on the PC.** A new value makes every stored WhatsApp and AI key unreadable. |
| `META_APP_SECRET` | Meta app WHCRM > App settings > Basic. Reset it there first if it was ever shared. |
| `AUTOMATION_CRON_SECRET` | New long random string: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `MS365_CLIENT_SECRET` | Azure app secret (optional, email sending) |
| `SEND_EMAIL_HOOK_SECRET` | Supabase > Auth > Hooks (optional) |
| `RESEND_API_KEY` | Resend (optional) |

```bash
firebase apphosting:secrets:set SUPABASE_SERVICE_ROLE_KEY
firebase apphosting:secrets:set ENCRYPTION_KEY
firebase apphosting:secrets:set META_APP_SECRET
firebase apphosting:secrets:set AUTOMATION_CRON_SECRET
```

When asked, let the CLI grant the backend access. For a secret created in the
Cloud console instead, run `firebase apphosting:secrets:grantaccess NAME --backend stayline`.

Optional secrets are commented out in `apphosting.yaml`; uncomment a line only
after its secret exists, or the build fails.

The Meta access token, phone number IDs and AI provider keys are **not** env
vars. They are stored encrypted in the database and changed in
Settings > WhatsApp and Settings > AI Assistant.

## 4. Scheduled jobs (Cloud Scheduler)

Cloud Run gives idle instances no CPU, so the built-in once-a-minute scheduler
is switched off there (`INTERNAL_SCHEDULER=off`, and it detects Cloud Run on
its own). Three Cloud Scheduler jobs take over. Cloud Scheduler includes three
free jobs per billing account.

| Job | URL | Schedule | Runs |
|---|---|---|---|
| `stayline-automations` | `/api/automations/cron` | `* * * * *` | automation waits, scheduled broadcasts, snoozed chats, CSAT surveys, Zapier/Make webhook delivery |
| `stayline-flows` | `/api/flows/cron` | `*/5 * * * *` | flow timeouts |
| `stayline-maintenance` | `/api/maintenance/cron` | `30 3 * * *` | activity log clean-up |

Each job: target HTTP, method GET, header `x-cron-secret` = the
`AUTOMATION_CRON_SECRET` value, time zone Europe/London. With gcloud:

```bash
gcloud scheduler jobs create http stayline-automations \
  --location=europe-west4 --schedule="* * * * *" --time-zone="Europe/London" \
  --uri="https://<live-domain>/api/automations/cron" --http-method=GET \
  --headers="x-cron-secret=<paste-on-your-PC-only>"
```

## 5. Switch-over checklist

1. Rollout green; sign in at the hosted address.
2. Supabase > Auth > URL configuration: add the new address (and custom
   domain) to Redirect URLs; set Site URL to the live address.
3. Supabase > Auth > Hooks: if the Send Email hook is on, point it at
   `https://<live-domain>/api/auth/send-email-hook`.
4. Meta app WHCRM > WhatsApp > Configuration: callback URL
   `https://<live-domain>/api/whatsapp/webhook`, same verify token. From then
   on, inbound messages go to the hosted app, not the PC.
5. Settings > WhatsApp > Validate now shows Working; send and receive a test.
6. Optional custom domain: App Hosting > backend > Settings > Domains, add
   for example `stayline.staywiseconsulting.com`, create the DNS records it
   shows, then set `NEXT_PUBLIC_SITE_URL` (and `ALLOWED_INVITE_HOSTS`) in
   `apphosting.yaml` and repeat steps 2 to 4 with the custom domain.

## Notes

- CSP needs no change: the app only talks to `'self'`, Supabase and Meta.
  It is built from `NEXT_PUBLIC_SUPABASE_URL`, which is why that value is
  available at build time.
- Console values override `apphosting.yaml`; per-environment files such as
  `apphosting.staging.yaml` override it too.
- Logs: Firebase console > App Hosting > backend > Logs, or Cloud Logging.
- Cloud Run gives an instance almost no CPU after the response is sent, so
  Next's `after()` work crawls there (an AI reply took about 95 s). Routes
  that used `after()` now call `runAfterResponse`
  (`src/lib/runtime/after-response.ts`), which runs the work inline,
  before the response, when `K_SERVICE` is set. The WhatsApp webhook
  therefore finishes processing before it acknowledges Meta; if Meta
  retries, the duplicate is dropped by the `wamid` unique check. Force a
  mode with `AFTER_RESPONSE_MODE=inline` or `AFTER_RESPONSE_MODE=defer`.
- Follow-up: the broadcast fan-out routes (`src/app/api/v1/broadcasts/route.ts`
  and `src/app/api/whatsapp/broadcast/[id]/resume/route.ts`) still use
  `after()` because they can run for minutes, so broadcasts may be slow on
  App Hosting until they move to a queue or a scheduled job.
