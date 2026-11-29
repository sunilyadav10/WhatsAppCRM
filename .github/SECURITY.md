# Security Policy

StayLine is built and run by [StayWise Consulting](https://staywiseconsulting.com).

## Reporting a vulnerability

**Do not open a public GitHub issue for security bugs.** Report
privately by email to `support@staywiseconsulting.com` with `[StayLine security]` in the
subject.

Include, if you can:

- A description of the issue and the impact.
- Reproduction steps or a proof of concept.
- The commit or release you're testing against.
- Whether you'd like credit in the eventual disclosure.

## What to expect

- **Acknowledgement** within 72 hours.
- **Initial assessment** (severity, affected versions, whether a
  workaround exists) within one week.
- **Fix and coordinated disclosure** on a timeline proportional to
  severity. Critical issues ship a patch as soon as one is ready.

## Scope

In scope:
- Anything in this repository, including webhook and auth flows, token
  encryption, RLS policies, the email hook and the built-in scheduler.
- Default configurations shipped in `docs/`.

Out of scope:
- Vulnerabilities in Supabase, Next.js, Node.js, Microsoft 365, Resend
  or other dependencies; please report those to their maintainers.
- Issues that require a pre-compromised deployment (for example a
  leaked service-role key) unless they widen the blast radius.
- Social engineering or physical attacks.

## Safe harbor

Research conducted under this policy is authorized. We won't pursue
legal action against anyone who makes a good-faith effort to avoid
data destruction, privacy violations or service disruption, gives us
reasonable time to respond before any public disclosure, and doesn't
exploit the issue beyond what's necessary to demonstrate it.
