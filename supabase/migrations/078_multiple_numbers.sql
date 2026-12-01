-- ============================================================
-- 078: More than one WhatsApp number per account
--
--   * whatsapp_config can now hold several rows per account. Exactly
--     one is the main number (is_primary); every existing row becomes
--     the main number, so single-number accounts behave as before.
--     label is an optional name shown in the inbox ("Front desk");
--     display_phone is the number as Meta shows it.
--   * conversations.whatsapp_config_id: the number the customer last
--     wrote to. Replies go out from that number; when it is empty or
--     the number was removed, the main number is used.
--   * make_primary_whatsapp_number(id): switch the main number in one
--     step so there is never a moment without one. Runs with the
--     caller's rights, so only admins (RLS) can do it.
-- ============================================================

alter table public.whatsapp_config
  add column if not exists is_primary boolean not null default true;

alter table public.whatsapp_config
  add column if not exists label text;

-- The number as people know it ("+91 91510 50709"), from Meta.
alter table public.whatsapp_config
  add column if not exists display_phone text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'whatsapp_config_label_length') then
    alter table public.whatsapp_config
      add constraint whatsapp_config_label_length
      check (label is null or char_length(label) between 1 and 60);
  end if;
end $$;

-- One account, many numbers: replace UNIQUE(account_id) with "one main
-- number per account". phone_number_id stays globally unique (013).
alter table public.whatsapp_config drop constraint if exists whatsapp_config_account_id_key;

create unique index if not exists whatsapp_config_one_primary
  on public.whatsapp_config (account_id)
  where is_primary;

create index if not exists whatsapp_config_account_idx
  on public.whatsapp_config (account_id);

alter table public.conversations
  add column if not exists whatsapp_config_id uuid
  references public.whatsapp_config(id) on delete set null;

create index if not exists conversations_whatsapp_config_idx
  on public.conversations (whatsapp_config_id)
  where whatsapp_config_id is not null;

create or replace function public.make_primary_whatsapp_number(p_id uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_account uuid;
begin
  select account_id into v_account from public.whatsapp_config where id = p_id;
  if v_account is null then
    raise exception 'number not found' using errcode = 'P0002';
  end if;
  update public.whatsapp_config
     set is_primary = false, updated_at = now()
   where account_id = v_account and is_primary and id <> p_id;
  update public.whatsapp_config
     set is_primary = true, updated_at = now()
   where id = p_id;
  if not found then
    raise exception 'number not found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.make_primary_whatsapp_number(uuid) from public, anon;
grant execute on function public.make_primary_whatsapp_number(uuid) to authenticated, service_role;
