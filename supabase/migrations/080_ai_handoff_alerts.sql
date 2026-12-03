-- ============================================================
-- 080: Tell people when the AI assistant stops
--
--   * ai_configs.handoff_message: optional message the customer gets
--     when the assistant hands the chat to a person or reaches its reply
--     limit. Empty means the built-in line in the customer's language.
--   * Notification type 'ai_handoff' and notify_ai_handoff(): when the
--     assistant stops, the person who now owns the chat is told, with
--     the reason. Recipients: the assigned agent; otherwise the members
--     of the chat's team; otherwise the account's owners and admins.
--     Called by the server with the service role only.
-- ============================================================

alter table public.ai_configs
  add column if not exists handoff_message text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'ai_configs_handoff_message_len'
  ) then
    alter table public.ai_configs
      add constraint ai_configs_handoff_message_len
      check (handoff_message is null or char_length(handoff_message) <= 500);
  end if;
end $$;

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications
  add constraint notifications_type_check
  check (type in ('conversation_assigned', 'mention', 'snooze_ended', 'ai_handoff'));

create or replace function public.notify_ai_handoff(p_conversation uuid, p_reason text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_account uuid;
  v_contact uuid;
  v_agent uuid;
  v_team uuid;
  v_recipients uuid[];
  v_count integer;
begin
  select account_id, contact_id, assigned_agent_id, team_id
    into v_account, v_contact, v_agent, v_team
  from conversations where id = p_conversation;
  if v_account is null then
    return 0;
  end if;

  if v_agent is not null then
    v_recipients := array[v_agent];
  elsif v_team is not null then
    select coalesce(array_agg(tm.user_id), '{}') into v_recipients
    from team_members tm
    join profiles p on p.user_id = tm.user_id and p.account_id = v_account
    where tm.team_id = v_team;
  end if;

  if v_recipients is null or cardinality(v_recipients) = 0 then
    select coalesce(array_agg(p.user_id), '{}') into v_recipients
    from profiles p
    where p.account_id = v_account
      and p.account_role in ('owner', 'admin');
  end if;

  insert into notifications (account_id, user_id, type, conversation_id, contact_id, title, body)
  select v_account, r, 'ai_handoff', p_conversation, v_contact,
         'AI assistant needs a person',
         left(coalesce(nullif(btrim(p_reason), ''), 'The AI assistant stopped replying.'), 300)
  from unnest(v_recipients) r;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.notify_ai_handoff(uuid, text) from public, anon, authenticated;
grant execute on function public.notify_ai_handoff(uuid, text) to service_role;
