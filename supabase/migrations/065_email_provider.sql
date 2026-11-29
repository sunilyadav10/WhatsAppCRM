-- ============================================================
-- 065_email_provider
--
-- Per-account email provider (Settings > Email). When a row exists and
-- is enabled, the account's own emails (team invites) go out through
-- it; otherwise the deployment's default sender from the environment is
-- used. Sign-up and password emails always use the deployment default,
-- because Supabase Auth is shared by every account.
--
-- credentials_encrypted holds the provider secrets as JSON, encrypted
-- with the app's ENCRYPTION_KEY (same scheme as whatsapp_config). The
-- API never returns it to the browser. Admin+ only, including reads.
-- Idempotent.
-- ============================================================

create table if not exists public.email_provider_configs (
  account_id uuid primary key references public.accounts(id) on delete cascade,
  provider text not null check (provider in ('resend', 'ms365')),
  from_email text not null,
  from_name text,
  reply_to text,
  credentials_encrypted text not null,
  enabled boolean not null default true,
  last_check_at timestamptz,
  last_check_status text check (last_check_status is null or last_check_status in ('working', 'broken')),
  last_check_error text,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.email_provider_configs enable row level security;

drop policy if exists email_provider_configs_select on public.email_provider_configs;
drop policy if exists email_provider_configs_insert on public.email_provider_configs;
drop policy if exists email_provider_configs_update on public.email_provider_configs;
drop policy if exists email_provider_configs_delete on public.email_provider_configs;

create policy email_provider_configs_select on public.email_provider_configs
  for select using (is_account_member(account_id, 'admin'));
create policy email_provider_configs_insert on public.email_provider_configs
  for insert with check (is_account_member(account_id, 'admin'));
create policy email_provider_configs_update on public.email_provider_configs
  for update using (is_account_member(account_id, 'admin'));
create policy email_provider_configs_delete on public.email_provider_configs
  for delete using (is_account_member(account_id, 'admin'));

drop trigger if exists set_updated_at on public.email_provider_configs;
create trigger set_updated_at before update on public.email_provider_configs
  for each row execute function update_updated_at_column();
