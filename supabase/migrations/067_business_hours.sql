-- ============================================================
-- 067_business_hours
--
-- Business hours and an automatic away message.
--
-- accounts.business_hours  jsonb, null = not set (always open):
--   { "timezone": "Europe/London",
--     "days": { "mon": [{"from":"09:00","to":"17:00"}], "sat": [], ... } }
--   A day with an empty list (or missing) is closed.
-- accounts.away_message_enabled / away_message
--   When on, a customer who writes outside business hours gets the
--   away message, at most once per conversation per closed period
--   (tracked by conversations.away_message_sent_at).
-- Idempotent.
-- ============================================================

alter table public.accounts
  add column if not exists business_hours jsonb,
  add column if not exists away_message_enabled boolean not null default false,
  add column if not exists away_message text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'accounts_away_message_len') then
    alter table public.accounts
      add constraint accounts_away_message_len
      check (away_message is null or char_length(away_message) <= 1000);
  end if;
end $$;

alter table public.conversations
  add column if not exists away_message_sent_at timestamptz;
