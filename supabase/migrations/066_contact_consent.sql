-- ============================================================
-- 066_contact_consent
--
-- WhatsApp opt-in / opt-out.
--
-- contacts.opted_out_at   set when a contact asks to stop marketing
--                         messages (STOP keyword, an agent, the API).
--                         While set, broadcasts skip the contact.
-- contacts.consent_source where the latest change came from.
-- contacts.consent_updated_at
--
-- accounts.consent_*      the keywords that opt out / back in, the
--                         automatic confirmation replies, and an on/off
--                         switch. NULL keyword or reply columns mean
--                         "use the built-in defaults".
--
-- broadcast_recipients    a BEFORE INSERT trigger marks an opted-out
--                         contact's row 'failed' with "Opted out", so
--                         every way of creating a broadcast (wizard,
--                         public API, MCP) skips them and the report
--                         shows why.
-- Idempotent.
-- ============================================================

alter table public.contacts
  add column if not exists opted_out_at timestamptz,
  add column if not exists consent_source text,
  add column if not exists consent_updated_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'contacts_consent_source_check') then
    alter table public.contacts
      add constraint contacts_consent_source_check
      check (consent_source is null or consent_source in ('keyword', 'agent', 'api', 'import'));
  end if;
end $$;

create index if not exists idx_contacts_opted_out
  on public.contacts (account_id)
  where opted_out_at is not null;

alter table public.accounts
  add column if not exists consent_keywords_enabled boolean not null default true,
  add column if not exists opt_out_keywords text[],
  add column if not exists opt_in_keywords text[],
  add column if not exists opt_out_reply text,
  add column if not exists opt_in_reply text;

create or replace function public.skip_opted_out_broadcast_recipient()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'pending' and exists (
    select 1 from public.contacts c
    where c.id = new.contact_id and c.opted_out_at is not null
  ) then
    new.status := 'failed';
    new.error_message := 'Opted out';
  end if;
  return new;
end;
$$;

drop trigger if exists skip_opted_out_broadcast_recipient on public.broadcast_recipients;
create trigger skip_opted_out_broadcast_recipient
  before insert on public.broadcast_recipients
  for each row execute function public.skip_opted_out_broadcast_recipient();
