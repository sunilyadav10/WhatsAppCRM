# Working on StayLine

StayLine is developed by [StayWise Consulting](https://staywiseconsulting.com).
This page is the day-to-day guide for anyone changing the code.

## Run it

```bash
cp .env.local.example .env.local   # Supabase, Meta, email values
npm install
npm run dev
```

## Branches and pull requests

- Branch off the latest `main`; one logical change per PR.
- Fill in the PR template, especially the **Test plan**.
- Run `npm run typecheck`, `npm run lint` and `npm test` first.
- New database changes go in a new numbered file under
  `supabase/migrations/`. Never edit the SQL of a migration that has
  been applied; add a new one.
- Note anything people must do after merging (apply a migration, set
  an env var) in the PR and in [`CHANGELOG.md`](./CHANGELOG.md).
- First line of a commit message is short and imperative; the body
  explains why.

## Product rules

- One shared core for every business. Hotel features live in their
  own module, switched on per account, and the core never imports it.
- Plain, human wording in the interface. Icons, not emojis.
- Every user-facing string goes through `messages/*.json` in all four
  languages.
- Brand name, owner and logo come from `src/lib/brand.ts`; nothing
  else hard-codes them.

## Reporting problems

Bugs: open an issue with the bug report template. Security issues:
never in public; follow [SECURITY.md](./.github/SECURITY.md).

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server on port 3000. |
| `npm run build` | Production build. |
| `npm run typecheck` | `tsc --noEmit`. |
| `npm run lint` | ESLint. |
| `npm test` | Vitest, all tests. |
| `npm run email:templates` | Regenerate `supabase/templates/*.html` from source. |
| `npm run format` | Prettier write. |
