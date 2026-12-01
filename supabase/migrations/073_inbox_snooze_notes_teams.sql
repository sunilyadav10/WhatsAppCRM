-- ============================================================
-- 073_inbox_snooze_notes_teams
--
-- Three inbox features that help a team keep up with customers:
--
-- 1. Snooze. conversations.snoozed_until hides a chat from the inbox
--    until that time. A new customer message wakes it at once (trigger
--    below); otherwise wake_snoozed_conversations(), run by the built-in
--    scheduler, clears it when the time comes and tells the assignee.
--
-- 2. Internal notes with @mentions. conversation_notes holds notes
--    teammates leave inside a chat. They are never sent to the
--    customer. Each mentioned teammate gets a notification.
--
-- 3. Team queues. teams + team_members group teammates (for example
--    Sales, Support). conversations.team_id puts a chat in a team's
--    queue; auto-assignment then only picks members of that team.
--
-- Notification types gain 'mention' and 'snooze_ended'.
-- Idempotent. Next migration: 074.
-- ============================================================

-- ---- 1. Snooze ------------------------------------------------

alter table public.conversations
  add column if not exists snoozed_until timestamptz,
  add column if not exists snoozed_by uuid;

create index if not exists idx_conversations_snoozed_until
  on public.conversations (snoozed_until)
  where snoozed_until is not null;

-- A customer writing in wakes the chat straight away.
create or replace function public.wake_snoozed_on_customer_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.sender_type = 'customer' then
    update conversations
       set snoozed_until = null, snoozed_by = null
     where id = new.conversation_id
       and snoozed_until is not null;
  end if;
  return new;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'messages_wake_snoozed'
      and tgrelid = 'public.messages'::regclass
  ) then
    create trigger messages_wake_snoozed
      after insert on public.messages
      for each row execute function public.wake_snoozed_on_customer_message();
  end if;
end $$;

-- ---- 2. Team queues -----------------------------------------

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  color text not null default '#e2531f' check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now()
);

create unique index if not exists teams_account_name_unique
  on public.teams (account_id, lower(btrim(name)));

create table if not exists public.team_members (
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

create index if not exists idx_team_members_user on public.team_members (user_id);

alter table public.teams enable row level security;
alter table public.team_members enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'teams' and policyname = 'teams_select') then
    create policy teams_select on public.teams for select using (is_account_member(account_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'teams' and policyname = 'teams_insert') then
    create policy teams_insert on public.teams for insert with check (is_account_member(account_id, 'admin'));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'teams' and policyname = 'teams_update') then
    create policy teams_update on public.teams for update
      using (is_account_member(account_id, 'admin'))
      with check (is_account_member(account_id, 'admin'));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'teams' and policyname = 'teams_delete') then
    create policy teams_delete on public.teams for delete using (is_account_member(account_id, 'admin'));
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'team_members' and policyname = 'team_members_select') then
    create policy team_members_select on public.team_members for select using (is_account_member(account_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'team_members' and policyname = 'team_members_insert') then
    create policy team_members_insert on public.team_members for insert with check (is_account_member(account_id, 'admin'));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'team_members' and policyname = 'team_members_delete') then
    create policy team_members_delete on public.team_members for delete using (is_account_member(account_id, 'admin'));
  end if;
end $$;

-- A team member must belong to the team's account, and the row's
-- account_id must match the team's.
create or replace function public.check_team_member_account()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_team_account uuid;
begin
  select account_id into v_team_account from teams where id = new.team_id;
  if v_team_account is null or v_team_account <> new.account_id then
    raise exception 'team does not belong to this account' using errcode = '42501';
  end if;
  if not exists (
    select 1 from profiles p where p.user_id = new.user_id and p.account_id = new.account_id
  ) then
    raise exception 'user is not a member of this account' using errcode = '42501';
  end if;
  return new;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'team_members_check_account'
      and tgrelid = 'public.team_members'::regclass
  ) then
    create trigger team_members_check_account
      before insert or update on public.team_members
      for each row execute function public.check_team_member_account();
  end if;
end $$;

alter table public.conversations
  add column if not exists team_id uuid references public.teams(id) on delete set null;

create index if not exists idx_conversations_team on public.conversations (team_id) where team_id is not null;

-- A chat can only sit in a queue of its own account.
create or replace function public.check_conversation_team_account()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.team_id is not null and not exists (
    select 1 from teams t where t.id = new.team_id and t.account_id = new.account_id
  ) then
    raise exception 'team does not belong to this account' using errcode = '42501';
  end if;
  return new;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'conversations_check_team'
      and tgrelid = 'public.conversations'::regclass
  ) then
    create trigger conversations_check_team
      before insert or update of team_id on public.conversations
      for each row execute function public.check_conversation_team_account();
  end if;
end $$;

-- When someone leaves the account, take them out of its teams.
create or replace function public.remove_team_memberships_on_leave()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.account_id is not null and (tg_op = 'DELETE' or new.account_id is distinct from old.account_id) then
    delete from team_members where user_id = old.user_id and account_id = old.account_id;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'profiles_remove_team_memberships'
      and tgrelid = 'public.profiles'::regclass
  ) then
    create trigger profiles_remove_team_memberships
      after update of account_id or delete on public.profiles
      for each row execute function public.remove_team_memberships_on_leave();
  end if;
end $$;

-- ---- 3. Internal notes with @mentions -----------------------

create table if not exists public.conversation_notes (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  mentions uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  edited_at timestamptz
);

create index if not exists idx_conversation_notes_conversation
  on public.conversation_notes (conversation_id, created_at);

alter table public.conversation_notes enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'conversation_notes' and policyname = 'conversation_notes_select') then
    create policy conversation_notes_select on public.conversation_notes
      for select using (is_account_member(account_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'conversation_notes' and policyname = 'conversation_notes_insert') then
    create policy conversation_notes_insert on public.conversation_notes
      for insert with check (
        is_account_member(account_id, 'agent')
        and author_id = auth.uid()
        and exists (
          select 1 from conversations c
          where c.id = conversation_id and c.account_id = conversation_notes.account_id
        )
      );
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'conversation_notes' and policyname = 'conversation_notes_update') then
    create policy conversation_notes_update on public.conversation_notes
      for update using (author_id = auth.uid() and is_account_member(account_id, 'agent'))
      with check (author_id = auth.uid() and is_account_member(account_id, 'agent'));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'conversation_notes' and policyname = 'conversation_notes_delete') then
    create policy conversation_notes_delete on public.conversation_notes
      for delete using (
        (author_id = auth.uid() and is_account_member(account_id, 'agent'))
        or is_account_member(account_id, 'admin')
      );
  end if;
end $$;

-- Only the text can change after posting.
revoke update on public.conversation_notes from authenticated;
grant update (body, mentions, edited_at) on public.conversation_notes to authenticated;

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications
  add constraint notifications_type_check
  check (type in ('conversation_assigned', 'mention', 'snooze_ended'));

-- Tell each mentioned teammate. Mentions of people outside the
-- account, or of the author, are ignored.
create or replace function public.notify_note_mentions()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_author_name text;
  v_contact uuid;
  v_new uuid[];
begin
  if new.mentions is null or cardinality(new.mentions) = 0 then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    select coalesce(array_agg(m), '{}') into v_new
    from unnest(new.mentions) m
    where not (m = any(coalesce(old.mentions, '{}')));
  else
    v_new := new.mentions;
  end if;
  if cardinality(v_new) = 0 then
    return new;
  end if;

  select full_name into v_author_name from profiles where user_id = new.author_id;
  select contact_id into v_contact from conversations where id = new.conversation_id;

  insert into notifications (account_id, user_id, type, conversation_id, contact_id, actor_user_id, title, body)
  select new.account_id, p.user_id, 'mention', new.conversation_id, v_contact, new.author_id,
         coalesce(nullif(btrim(v_author_name), ''), 'A teammate') || ' mentioned you',
         left(new.body, 200)
  from profiles p
  where p.account_id = new.account_id
    and p.user_id = any(v_new)
    and p.user_id is distinct from new.author_id;

  return new;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'conversation_notes_notify_mentions'
      and tgrelid = 'public.conversation_notes'::regclass
  ) then
    create trigger conversation_notes_notify_mentions
      after insert or update of mentions on public.conversation_notes
      for each row execute function public.notify_note_mentions();
  end if;
end $$;

-- ---- Snooze wake-up job -------------------------------------

-- Called by the scheduler with the service role. Clears snoozes that
-- are due and tells the assignee (or whoever snoozed it). The
-- recipient is read in `due`, before the update clears snoozed_by.
create or replace function public.wake_snoozed_conversations(p_limit integer default 200)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
begin
  with due as (
    select id, account_id, contact_id, coalesce(assigned_agent_id, snoozed_by) as recipient
    from conversations
    where snoozed_until is not null and snoozed_until <= now()
    order by snoozed_until
    limit greatest(1, least(coalesce(p_limit, 200), 1000))
    for update skip locked
  ),
  woken as (
    update conversations c
       set snoozed_until = null, snoozed_by = null
      from due
     where c.id = due.id
    returning c.id
  ),
  notified as (
    insert into notifications (account_id, user_id, type, conversation_id, contact_id, title, body)
    select d.account_id, d.recipient, 'snooze_ended', d.id, d.contact_id,
           'Snooze ended',
           coalesce(nullif(btrim(ct.name), ''), ct.phone)
    from due d
    join woken w on w.id = d.id
    left join contacts ct on ct.id = d.contact_id
    where d.recipient is not null
      and exists (select 1 from profiles p where p.user_id = d.recipient and p.account_id = d.account_id)
    returning 1
  )
  select count(*) into v_count from woken;
  return v_count;
end;
$$;

revoke all on function public.wake_snoozed_conversations(integer) from public, anon, authenticated;
grant execute on function public.wake_snoozed_conversations(integer) to service_role;

-- Live updates for notes in an open chat.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversation_notes'
  ) then
    alter publication supabase_realtime add table public.conversation_notes;
  end if;
end $$;
