-- ============================================================
-- 070_email_default_check
--
-- Remembers the last "Send test email" result per account when the
-- deployment's default sender (from the environment) is the one in use,
-- so Settings > Email can show "Last tested" instead of "Never" after a
-- reload. Results for an account's own sender stay on
-- email_provider_configs. Admin+ only. Idempotent, additive.
-- ============================================================

create table if not exists public.email_default_checks (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  from_email text,
  last_check_at timestamptz not null default now(),
  last_check_status text not null check (last_check_status in ('working', 'broken')),
  last_check_error text
);

alter table public.email_default_checks enable row level security;

drop policy if exists email_default_checks_select on public.email_default_checks;
drop policy if exists email_default_checks_insert on public.email_default_checks;
drop policy if exists email_default_checks_update on public.email_default_checks;

create policy email_default_checks_select on public.email_default_checks
  for select using (is_account_member(account_id, 'admin'));
create policy email_default_checks_insert on public.email_default_checks
  for insert with check (is_account_member(account_id, 'admin'));
create policy email_default_checks_update on public.email_default_checks
  for update using (is_account_member(account_id, 'admin'));
