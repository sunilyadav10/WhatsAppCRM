-- ============================================================
-- 061_whatsapp_connection_health
--
-- Persist the result of the WhatsApp "Validate now" check so the
-- settings page can show whether the connection is working or broken,
-- and when that was last confirmed, instead of only a local
-- registration timestamp that goes stale when the number is registered
-- in Meta directly.
--
--   last_check_at      when the check last ran
--   last_check_status  'working' | 'broken'
--   last_check_detail  { checks: {...}, errors: [...] } from that run
--   last_inbound_at    when the webhook last received a message for
--                      this number (live proof that delivery works)
--
-- Nullable, no backfill. Idempotent.
-- ============================================================

alter table public.whatsapp_config
  add column if not exists last_check_at timestamptz,
  add column if not exists last_check_status text,
  add column if not exists last_check_detail jsonb,
  add column if not exists last_inbound_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'whatsapp_config_last_check_status_check'
  ) then
    alter table public.whatsapp_config
      add constraint whatsapp_config_last_check_status_check
      check (last_check_status is null or last_check_status in ('working', 'broken'));
  end if;
end $$;
