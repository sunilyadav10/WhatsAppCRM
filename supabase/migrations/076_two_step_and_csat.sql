-- ============================================================
-- 076: two-step sign-in and satisfaction surveys
--
-- Two-step sign-in (Supabase MFA, authenticator apps):
--   * public.mfa_satisfied(): true when the caller's session reached
--     aal2, or the caller has no verified second factor. A person who
--     turned two-step on cannot read or write anything with a session
--     that only passed the password step, even by calling the REST API
--     directly. The app's proxy sends that session to /login/verify.
--   * public.ensure_mfa_guard(): adds the restrictive "mfa_guard"
--     policy to every RLS table in public that lacks it. New tables in
--     later migrations should call it again: select public.ensure_mfa_guard();
--   * accounts.require_two_step: an admin can require it for everyone.
--
-- Satisfaction surveys (CSAT):
--   * accounts.csat_*: switch, question, thank-you text, delay.
--   * csat_surveys: one row per closed chat that was asked, with the
--     1 to 5 answer. Written only by the server (service role).
--   * due_csat_conversations(): closed chats ready to be asked, inside
--     the customer's 24 hour window. Service role only.
-- ============================================================

-- ---------- two-step sign-in ----------

create or replace function public.mfa_satisfied()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
    or not exists (
      select 1 from auth.mfa_factors f
      where f.user_id = auth.uid() and f.status = 'verified'
    );
$$;

revoke all on function public.mfa_satisfied() from public, anon;
grant execute on function public.mfa_satisfied() to authenticated, service_role;

create or replace function public.ensure_mfa_guard()
returns integer
language plpgsql
set search_path = public
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select c.relname
    from pg_class c
    join pg_namespace ns on ns.oid = c.relnamespace
    where ns.nspname = 'public'
      and c.relkind in ('r', 'p')
      and c.relrowsecurity
      and not exists (
        select 1 from pg_policies p
        where p.schemaname = 'public' and p.tablename = c.relname and p.policyname = 'mfa_guard'
      )
  loop
    execute format(
      'create policy mfa_guard on public.%I as restrictive for all to authenticated
         using ((select public.mfa_satisfied())) with check ((select public.mfa_satisfied()))',
      r.relname
    );
    n := n + 1;
  end loop;
  return n;
end;
$$;

revoke all on function public.ensure_mfa_guard() from public, anon, authenticated;

alter table public.accounts
  add column if not exists require_two_step boolean not null default false;

-- ---------- satisfaction surveys ----------

alter table public.accounts
  add column if not exists csat_enabled boolean not null default false,
  add column if not exists csat_question text,
  add column if not exists csat_thanks text,
  add column if not exists csat_delay_minutes integer not null default 5;

alter table public.accounts
  add constraint accounts_csat_delay_range check (csat_delay_minutes between 0 and 720);
alter table public.accounts
  add constraint accounts_csat_question_len check (csat_question is null or char_length(csat_question) <= 500);
alter table public.accounts
  add constraint accounts_csat_thanks_len check (csat_thanks is null or char_length(csat_thanks) <= 500);

create table if not exists public.csat_surveys (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  agent_id uuid,
  team_id uuid references public.teams(id) on delete set null,
  closed_at timestamptz not null,
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed', 'answered')),
  score smallint check (score between 1 and 5),
  error text,
  sent_at timestamptz,
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  unique (conversation_id, closed_at)
);

create index if not exists csat_surveys_account_created_idx on public.csat_surveys (account_id, created_at desc);
create index if not exists csat_surveys_contact_idx on public.csat_surveys (contact_id, created_at desc);

alter table public.csat_surveys enable row level security;

create policy csat_surveys_select on public.csat_surveys
  for select to authenticated
  using (public.is_account_member(account_id));

revoke insert, update, delete on public.csat_surveys from anon, authenticated;

create or replace function public.due_csat_conversations(p_limit integer default 50)
returns table (
  conversation_id uuid,
  account_id uuid,
  contact_id uuid,
  closed_at timestamptz,
  agent_id uuid,
  team_id uuid
)
language sql
stable
security definer
set search_path = public
as $$
  select c.id, c.account_id, c.contact_id, c.closed_at, c.assigned_agent_id, c.team_id
  from conversations c
  join accounts a on a.id = c.account_id
  join contacts ct on ct.id = c.contact_id
  where a.csat_enabled
    and c.status = 'closed'
    and c.closed_at is not null
    and c.closed_at <= now() - make_interval(mins => a.csat_delay_minutes)
    and c.closed_at > now() - interval '12 hours'
    -- Free-form messages need the customer's 24 hour window.
    and c.last_inbound_at > now() - interval '23 hours'
    -- Someone actually answered the customer.
    and c.last_reply_at is not null
    and ct.opted_out_at is null
    and not exists (
      select 1 from csat_surveys s
      where s.conversation_id = c.id and s.closed_at = c.closed_at
    )
    -- At most one survey a day per customer.
    and not exists (
      select 1 from csat_surveys s
      where s.contact_id = c.contact_id and s.created_at > now() - interval '1 day'
    )
  order by c.closed_at
  limit greatest(1, least(p_limit, 200));
$$;

revoke all on function public.due_csat_conversations(integer) from public, anon, authenticated;
grant execute on function public.due_csat_conversations(integer) to service_role;

-- Guard every RLS table, csat_surveys included.
select public.ensure_mfa_guard();
