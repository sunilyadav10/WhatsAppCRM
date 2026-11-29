# Pulling updates from the original template

StayLine is built on the open-source [wacrm](https://github.com/ArnasDon/wacrm) template. The **Upstream sync** workflow (`.github/workflows/upstream-sync.yml`) brings its fixes and features in without touching StayLine changes until you approve them.

## How it works

Every Monday at 06:00 UTC (or whenever you run it from the Actions tab):

1. It fetches `ArnasDon/wacrm` `main`. If there is nothing new, it stops.
2. It merges the new commits into the `upstream-sync` branch. It never pushes to `main` and never force-pushes.
3. It opens a pull request from `upstream-sync` into `main`, or updates the open one. The PR lists the upstream commits, any new database migrations, and any migration number clashes.
4. If upstream conflicts with StayLine changes, it opens an issue labelled `upstream-sync` listing the files instead.

CI runs on the sync PR like any other. Review it, then merge.

**Merge sync PRs with "Create a merge commit", not "Squash and merge".** A squash makes GitHub forget that the upstream commits are already in `main`, so they would be offered again every week and conflict.

## One-time setup: the sync token

The built-in Actions token cannot push upstream changes to workflow files, and pull requests it opens do not trigger CI. So the workflow uses a personal token:

1. Open GitHub → Settings → Developer settings → Personal access tokens → [Fine-grained tokens](https://github.com/settings/personal-access-tokens/new).
2. Name it `upstream-sync`, pick an expiry (one year is fine; put a reminder in your calendar), and under **Repository access** choose **Only select repositories** → this repository.
3. Under **Repository permissions** set **Contents**, **Issues**, **Pull requests** and **Workflows** to **Read and write**.
4. Generate it and copy the value.
5. In this repository: Settings → Secrets and variables → Actions → **New repository secret**, name `UPSTREAM_SYNC_TOKEN`, paste the value.
6. Go to Actions → **Upstream sync** → **Run workflow** to check it works.

Without the secret the workflow still runs with the built-in token, but it prints a warning and fails whenever upstream changes a workflow file.

## Database migrations

Supabase identifies a migration by the number before the first `_`. Upstream stopped at `060`, and StayLine's own migrations start at `061`, so upstream's next migrations will reuse numbers we already have. Git sees different file names and merges happily, but `supabase db push` would fail.

The sync PR flags any clash. To fix one, on the `upstream-sync` branch rename the incoming upstream file to the next free number, keeping upstream's files in their original order:

```sh
git fetch origin && git checkout upstream-sync
git mv supabase/migrations/061_upstream_name.sql supabase/migrations/0NN_upstream_name.sql
git commit -m "Renumber upstream migration to avoid a clash"
git push origin upstream-sync
```

Check `supabase/ci/verify-schema.sql` still passes (the Migrations check runs on the PR). Merging a sync PR does not change the live database: run `supabase db push` afterwards to apply new migrations.

## Keeping future syncs easy

- Prefer adding new files over editing upstream ones. Every edited upstream line is a possible conflict.
- Merge sync PRs promptly. Small weekly merges conflict far less than a catch-up after months.
- Keep branding in as few places as possible (config, `messages/`, assets).

## Syncing by hand

```sh
git remote add upstream https://github.com/ArnasDon/wacrm.git   # once
git fetch upstream
git checkout -B upstream-sync origin/main
git merge upstream/main          # resolve any conflicts
git push -f origin upstream-sync
```

Then run the workflow (it reuses the branch and opens the PR) or open the PR yourself.
