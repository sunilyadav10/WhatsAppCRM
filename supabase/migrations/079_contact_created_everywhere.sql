-- ============================================================
-- 079: contact.created for every new contact
--
-- The Zapier / Make event "contact.created" used to fire only when a
-- stranger first wrote in on WhatsApp. Contacts added by hand, imported
-- from a file or created through the API never reached the receiver.
--
-- A database trigger now queues the event for every new contact, from
-- any source, in webhook_event_outbox. The built-in scheduler (and the
-- cron endpoint) delivers queued events about once a minute through the
-- same signed delivery as every other event. Nothing is queued for an
-- account with no active endpoint subscribed to the event, so the table
-- stays empty for everyone not using it.
--
-- claim_webhook_outbox(limit) hands out undelivered rows once (skip
-- locked) and clears delivered rows older than 7 days.
-- ============================================================

create table if not exists public.webhook_event_outbox (
  id bigserial primary key,
  account_id uuid not null references public.accounts(id) on delete cascade,
  event text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  delivered_at timestamptz
);

create index if not exists idx_webhook_event_outbox_pending
  on public.webhook_event_outbox (created_at)
  where delivered_at is null;

-- Server-only table: RLS on with no policies, so only the service role
-- reads or writes it.
alter table public.webhook_event_outbox enable row level security;
revoke all on public.webhook_event_outbox from anon, authenticated;

create or replace function public.queue_contact_created_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.account_id is null then
    return new;
  end if;
  if exists (
    select 1 from webhook_endpoints e
    where e.account_id = new.account_id
      and e.is_active
      and 'contact.created' = any (e.events)
  ) then
    insert into webhook_event_outbox (account_id, event, data)
    values (
      new.account_id,
      'contact.created',
      jsonb_build_object(
        'contact_id', new.id,
        'phone', nullif(new.phone, ''),
        'name', nullif(new.name, ''),
        'email', nullif(new.email, ''),
        'company', nullif(new.company, ''),
        'country', new.country
      )
    );
  end if;
  return new;
end;
$$;

revoke all on function public.queue_contact_created_event() from public, anon, authenticated;

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'contacts_queue_created_event') then
    create trigger contacts_queue_created_event
      after insert on public.contacts
      for each row execute function public.queue_contact_created_event();
  end if;
end $$;

create or replace function public.claim_webhook_outbox(p_limit integer default 100)
returns table (id bigint, account_id uuid, event text, data jsonb)
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from webhook_event_outbox o
  where o.delivered_at is not null
    and o.delivered_at < now() - interval '7 days';

  return query
  update webhook_event_outbox o
  set delivered_at = now()
  where o.id in (
    select p.id from webhook_event_outbox p
    where p.delivered_at is null
    order by p.created_at
    limit greatest(1, least(p_limit, 500))
    for update skip locked
  )
  returning o.id, o.account_id, o.event, o.data;
end;
$$;

revoke all on function public.claim_webhook_outbox(integer) from public, anon, authenticated;
grant execute on function public.claim_webhook_outbox(integer) to service_role;

select public.ensure_mfa_guard();
