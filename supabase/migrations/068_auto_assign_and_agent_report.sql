-- ============================================================
-- 068_auto_assign_and_agent_report
--
-- Auto-assignment of new chats, an assignment history, and the data
-- behind the agent performance report.
--
-- accounts.auto_assign_enabled  when on, a customer message in an open,
--   unassigned chat assigns it to a teammate: online first, then the
--   one with the fewest open chats.
-- accounts.auto_assign_pool     user ids taking part; null = everyone
--   who can reply (owner, admin, agent).
-- accounts.auto_assign_online_only  when on and nobody in the pool is
--   online, the chat stays unassigned instead of going to someone away.
-- conversation_assignments      one row per new assignee, written by a
--   trigger so every path (inbox, API, automations, AI) is counted.
-- agent_report(p_days, p_tz)    per-teammate numbers for the report.
-- Idempotent.
-- ============================================================

alter table public.accounts
  add column if not exists auto_assign_enabled boolean not null default false,
  add column if not exists auto_assign_pool uuid[],
  add column if not exists auto_assign_online_only boolean not null default false;

create table if not exists public.conversation_assignments (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  agent_id uuid not null,
  assigned_at timestamptz not null default now()
);

create index if not exists idx_conversation_assignments_account_time
  on public.conversation_assignments (account_id, assigned_at);
create index if not exists idx_conversation_assignments_agent
  on public.conversation_assignments (agent_id, assigned_at);

alter table public.conversation_assignments enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'conversation_assignments'
      and policyname = 'conversation_assignments_select'
  ) then
    create policy conversation_assignments_select on public.conversation_assignments
      for select using (is_account_member(account_id));
  end if;
end $$;

create or replace function public.log_conversation_assignment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.assigned_agent_id is not null
     and (tg_op = 'INSERT' or new.assigned_agent_id is distinct from old.assigned_agent_id) then
    insert into conversation_assignments (account_id, conversation_id, agent_id)
    values (new.account_id, new.id, new.assigned_agent_id);
  end if;
  return new;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'conversations_log_assignment'
      and tgrelid = 'public.conversations'::regclass
  ) then
    create trigger conversations_log_assignment
      after insert or update of assigned_agent_id on public.conversations
      for each row execute function public.log_conversation_assignment();
  end if;
end $$;

create or replace function public.agent_report(
  p_days integer,
  p_tz text default 'UTC'
) returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_account uuid;
  v_tz text := 'UTC';
  v_now timestamptz := now();
  v_start timestamptz;
  v_target integer;
  v_rows jsonb;
begin
  select p.account_id into v_account from profiles p where p.user_id = auth.uid();
  if v_account is null then
    raise exception 'caller is not a member of an account' using errcode = '42501';
  end if;
  if p_days is null or p_days not in (1, 7, 30, 90) then
    raise exception 'p_days must be one of 1, 7, 30, 90' using errcode = '22023';
  end if;
  if p_tz is not null then
    begin
      perform v_now at time zone p_tz;
      v_tz := p_tz;
    exception when invalid_parameter_value then
      v_tz := 'UTC';
    end;
  end if;

  v_start := (date_trunc('day', v_now at time zone v_tz) - make_interval(days => p_days - 1)) at time zone v_tz;
  select a.reply_target_minutes into v_target from accounts a where a.id = v_account;
  v_target := coalesce(v_target, 5);

  with msgs as (
    select m.id, m.conversation_id, m.created_at, m.sender_type, m.sender_id, m.status
    from messages m
    join conversations c on c.id = m.conversation_id
    where c.account_id = v_account
      and m.created_at >= v_start - interval '1 day'
  ),
  -- A "turn" starts at the first customer message after a non-customer
  -- message; its reply is the next agent message (same rule as the
  -- dashboard).
  streams as (
    select conversation_id, created_at, sender_type = 'customer' as is_customer,
      lag(sender_type = 'customer') over (partition by conversation_id order by created_at, id) as prev_customer
    from msgs
    where sender_type = 'customer' or (sender_type = 'agent' and status <> 'failed')
  ),
  turns as (
    select s.conversation_id, r.sender_id as agent,
      extract(epoch from r.created_at - s.created_at) / 60.0 as minutes
    from streams s
    cross join lateral (
      select m2.sender_id, m2.created_at
      from messages m2
      where m2.conversation_id = s.conversation_id
        and m2.created_at > s.created_at
        and m2.status <> 'failed'
        and m2.sender_type = 'agent'
      order by m2.created_at, m2.id
      limit 1
    ) r
    where s.is_customer and s.prev_customer is not true and s.created_at >= v_start
  ),
  members as (
    select p.user_id, p.full_name, p.account_role
    from profiles p
    where p.account_id = v_account
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'userId', mb.user_id,
    'name', mb.full_name,
    'role', mb.account_role,
    'assigned', (
      select count(*) from conversation_assignments ca
      where ca.account_id = v_account and ca.agent_id = mb.user_id and ca.assigned_at >= v_start
    ),
    'openNow', (
      select count(*) from conversations c
      where c.account_id = v_account and c.status <> 'closed' and c.assigned_agent_id = mb.user_id
    ),
    'chatsHandled', (
      select count(distinct m.conversation_id) from msgs m
      where m.sender_type = 'agent' and m.sender_id = mb.user_id
        and m.status <> 'failed' and m.created_at >= v_start
    ),
    'messagesSent', (
      select count(*) from msgs m
      where m.sender_type = 'agent' and m.sender_id = mb.user_id
        and m.status <> 'failed' and m.created_at >= v_start
    ),
    'replies', (select count(*) from turns t where t.agent = mb.user_id),
    'medianMinutes', (
      select percentile_cont(0.5) within group (order by minutes) from turns t where t.agent = mb.user_id
    ),
    'p90Minutes', (
      select percentile_cont(0.9) within group (order by minutes) from turns t where t.agent = mb.user_id
    ),
    'withinTarget', (
      select count(*) filter (where minutes <= v_target)::numeric / nullif(count(*), 0)
      from turns t where t.agent = mb.user_id
    )
  ) order by mb.full_name nulls last), '[]'::jsonb)
  into v_rows
  from members mb
  where mb.account_role in ('owner', 'admin', 'agent');

  return jsonb_build_object(
    'days', p_days,
    'periodStart', v_start,
    'replyTargetMinutes', v_target,
    'unassignedOpen', (
      select count(*) from conversations c
      where c.account_id = v_account and c.status <> 'closed' and c.assigned_agent_id is null
    ),
    'members', v_rows
  );
end;
$$;

alter function public.agent_report(integer, text) owner to postgres;
revoke all on function public.agent_report(integer, text) from public, anon;
grant execute on function public.agent_report(integer, text) to authenticated;
