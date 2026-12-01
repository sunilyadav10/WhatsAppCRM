-- ============================================================
-- 075_activity_log_ad_source_webhooks
--
-- 1. Activity log. Who did what in the account: contacts added,
--    changed or erased, chats assigned or closed, broadcasts,
--    automations and flows created or switched on, API keys, the
--    WhatsApp connection, members' roles, tags, segments and teams.
--    Rows are written by triggers (actor = auth.uid(); null means an
--    automation, the API or the system) and by server code for data
--    exports and erasures. Admins read it; nobody edits it.
--
-- 2. Ad source on contacts. A chat that starts from a Click to
--    WhatsApp ad carries a referral. ad_first keeps the first one,
--    ad_last the latest, so reports can credit the first touch. A
--    segment rule 'ad' picks contacts who came from an ad.
--
-- 3. Incoming webhook trigger. Automations of type 'webhook_received'
--    keep a secret token in trigger_config; this index finds them.
--
-- Idempotent. Next migration: 076.
-- ============================================================

create table if not exists public.activity_log (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (char_length(action) between 1 and 60),
  entity_type text not null check (char_length(entity_type) between 1 and 40),
  entity_id uuid,
  entity_label text check (entity_label is null or char_length(entity_label) <= 200),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists activity_log_account_created_idx
  on public.activity_log (account_id, created_at desc);
create index if not exists activity_log_entity_idx
  on public.activity_log (entity_type, entity_id);

alter table public.activity_log enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'activity_log' and policyname = 'activity_log_select') then
    create policy activity_log_select on public.activity_log for select using (is_account_member(account_id, 'admin'));
  end if;
end $$;

-- Writes come only from the triggers below (security definer) and the
-- service role. No insert/update policy for signed-in users.
revoke insert, update on public.activity_log from anon, authenticated;

create or replace function public.record_activity(
  p_account uuid,
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_label text,
  p_details jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Also skips rows for an account that is being removed: its own
  -- cascade must not be blocked by a log row pointing at it.
  if p_account is null or not exists (select 1 from accounts where id = p_account) then
    return;
  end if;
  insert into activity_log (account_id, actor_id, action, entity_type, entity_id, entity_label, details)
  values (p_account, auth.uid(), p_action, p_entity_type, p_entity_id, left(p_label, 200), coalesce(p_details, '{}'::jsonb));
end;
$$;

revoke all on function public.record_activity(uuid, text, text, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_activity(uuid, text, text, uuid, text, jsonb) to service_role;

-- Contacts -------------------------------------------------------
create or replace function public.activity_contacts()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_changed text[] := '{}';
begin
  if tg_op = 'INSERT' then
    perform record_activity(new.account_id, 'contact.created', 'contact', new.id, coalesce(nullif(new.name, ''), new.phone), '{}'::jsonb);
    return new;
  elsif tg_op = 'UPDATE' then
    if new.name is distinct from old.name then v_changed := v_changed || 'name'; end if;
    if new.email is distinct from old.email then v_changed := v_changed || 'email'; end if;
    if new.phone is distinct from old.phone then v_changed := v_changed || 'phone'; end if;
    if new.company is distinct from old.company then v_changed := v_changed || 'company'; end if;
    if new.country is distinct from old.country then v_changed := v_changed || 'country'; end if;
    if array_length(v_changed, 1) > 0 then
      perform record_activity(new.account_id, 'contact.updated', 'contact', new.id, coalesce(nullif(new.name, ''), new.phone), jsonb_build_object('fields', to_jsonb(v_changed)));
    end if;
    if (new.opted_out_at is null) <> (old.opted_out_at is null) then
      perform record_activity(new.account_id, case when new.opted_out_at is null then 'contact.opted_in' else 'contact.opted_out' end, 'contact', new.id, coalesce(nullif(new.name, ''), new.phone), '{}'::jsonb);
    end if;
    return new;
  else
    perform record_activity(old.account_id, 'contact.deleted', 'contact', old.id, coalesce(nullif(old.name, ''), old.phone), '{}'::jsonb);
    return old;
  end if;
end;
$$;

-- Conversations --------------------------------------------------
create or replace function public.activity_conversations()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_label text;
begin
  select coalesce(nullif(c.name, ''), c.phone) into v_label from contacts c where c.id = new.contact_id;
  if new.assigned_agent_id is distinct from old.assigned_agent_id then
    perform record_activity(new.account_id, case when new.assigned_agent_id is null then 'conversation.unassigned' else 'conversation.assigned' end, 'conversation', new.id, v_label,
      jsonb_build_object('from', old.assigned_agent_id, 'to', new.assigned_agent_id));
  end if;
  if new.status is distinct from old.status and new.status in ('closed', 'open') then
    perform record_activity(new.account_id, case when new.status = 'closed' then 'conversation.closed' else 'conversation.reopened' end, 'conversation', new.id, v_label, '{}'::jsonb);
  end if;
  if new.team_id is distinct from old.team_id then
    perform record_activity(new.account_id, 'conversation.team_changed', 'conversation', new.id, v_label,
      jsonb_build_object('from', old.team_id, 'to', new.team_id));
  end if;
  return new;
end;
$$;

-- Generic create / remove / rename for named rows -----------------
-- TG_ARGV[0] is the entity type ('broadcast', 'tag', ...).
create or replace function public.activity_named_rows()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type text := tg_argv[0];
  v_new jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  v_old jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_account uuid := (v_row->>'account_id')::uuid;
  v_id uuid := (v_row->>'id')::uuid;
  v_label text := v_row->>'name';
begin
  if tg_op = 'INSERT' then
    perform record_activity(v_account, v_type || '.created', v_type, v_id, v_label, '{}'::jsonb);
  elsif tg_op = 'UPDATE' then
    if v_new->>'name' is distinct from v_old->>'name' then
      perform record_activity(v_account, v_type || '.renamed', v_type, v_id, v_label, jsonb_build_object('from', v_old->>'name'));
    end if;
    if v_new ? 'is_active' and v_new->>'is_active' is distinct from v_old->>'is_active' then
      perform record_activity(v_account, v_type || case when (v_new->>'is_active')::boolean then '.activated' else '.paused' end, v_type, v_id, v_label, '{}'::jsonb);
    end if;
    if v_type = 'flow' and v_new->>'status' is distinct from v_old->>'status' then
      perform record_activity(v_account, 'flow.status_changed', v_type, v_id, v_label, jsonb_build_object('from', v_old->>'status', 'to', v_new->>'status'));
    end if;
    if v_type = 'broadcast' and v_new->>'status' is distinct from v_old->>'status' and v_new->>'status' in ('sending', 'scheduled') then
      perform record_activity(v_account, 'broadcast.' || (v_new->>'status'), v_type, v_id, v_label, jsonb_build_object('recipients', v_new->'total_recipients'));
    end if;
    if v_type = 'api_key' and v_new->>'revoked_at' is not null and v_old->>'revoked_at' is null then
      perform record_activity(v_account, 'api_key.revoked', v_type, v_id, v_label, '{}'::jsonb);
    end if;
  else
    perform record_activity(v_account, v_type || '.deleted', v_type, v_id, v_label, '{}'::jsonb);
  end if;
  return coalesce(new, old);
end;
$$;

-- WhatsApp connection: only the fields a person changes ------------
create or replace function public.activity_whatsapp_config()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform record_activity(new.account_id, 'whatsapp.connected', 'whatsapp', new.id, new.phone_number_id, '{}'::jsonb);
  elsif new.phone_number_id is distinct from old.phone_number_id
     or new.waba_id is distinct from old.waba_id
     or new.access_token is distinct from old.access_token then
    perform record_activity(new.account_id, 'whatsapp.updated', 'whatsapp', new.id, new.phone_number_id,
      jsonb_build_object(
        'number', new.phone_number_id is distinct from old.phone_number_id,
        'account', new.waba_id is distinct from old.waba_id,
        'token', new.access_token is distinct from old.access_token));
  end if;
  return new;
end;
$$;

-- Members: joining, leaving and role changes -----------------------
create or replace function public.activity_profiles()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_label text := coalesce(nullif(new.full_name, ''), new.email);
begin
  if new.account_id is distinct from old.account_id then
    if old.account_id is not null then
      perform record_activity(old.account_id, 'member.removed', 'member', new.user_id, v_label, '{}'::jsonb);
    end if;
    if new.account_id is not null then
      perform record_activity(new.account_id, 'member.joined', 'member', new.user_id, v_label, jsonb_build_object('role', new.account_role));
    end if;
  elsif new.account_role is distinct from old.account_role and new.account_id is not null then
    perform record_activity(new.account_id, 'member.role_changed', 'member', new.user_id, v_label,
      jsonb_build_object('from', old.account_role, 'to', new.account_role));
  end if;
  return new;
end;
$$;

do $$
declare
  r record;
begin
  if not exists (select 1 from pg_trigger where tgname = 'activity_contacts_trg') then
    create trigger activity_contacts_trg after insert or update or delete on public.contacts
      for each row execute function public.activity_contacts();
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'activity_conversations_trg') then
    create trigger activity_conversations_trg after update of assigned_agent_id, status, team_id on public.conversations
      for each row execute function public.activity_conversations();
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'activity_whatsapp_config_trg') then
    create trigger activity_whatsapp_config_trg after insert or update on public.whatsapp_config
      for each row execute function public.activity_whatsapp_config();
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'activity_profiles_trg') then
    create trigger activity_profiles_trg after update of account_id, account_role on public.profiles
      for each row execute function public.activity_profiles();
  end if;
  for r in
    select * from (values
      ('broadcasts', 'broadcast'),
      ('automations', 'automation'),
      ('flows', 'flow'),
      ('api_keys', 'api_key'),
      ('tags', 'tag'),
      ('segments', 'segment'),
      ('teams', 'team')
    ) as t(tbl, kind)
  loop
    if not exists (select 1 from pg_trigger where tgname = 'activity_' || r.tbl || '_trg') then
      execute format(
        'create trigger %I after insert or update or delete on public.%I for each row execute function public.activity_named_rows(%L)',
        'activity_' || r.tbl || '_trg', r.tbl, r.kind);
    end if;
  end loop;
end $$;

-- Ad source --------------------------------------------------------
alter table public.contacts
  add column if not exists ad_first jsonb,
  add column if not exists ad_last jsonb,
  add column if not exists ad_last_at timestamptz;

create index if not exists contacts_from_ad_idx on public.contacts (account_id) where ad_first is not null;

-- Webhook trigger lookup ------------------------------------------
create index if not exists automations_webhook_token_idx
  on public.automations ((trigger_config->>'token'))
  where trigger_type = 'webhook_received';

-- Segment rules learn the 'ad' field (from_ad, not_from_ad, ad_is).
create or replace function public.contact_matches_rule(p_contact public.contacts, p_cond jsonb)
returns boolean
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_field text := p_cond->>'field';
  v_op text := p_cond->>'op';
  v_value text := p_cond->>'value';
  v_days integer;
  v_id uuid;
  v_text text;
  v_status text;
  v_button text;
  v_ts timestamptz;
begin
  if v_field = 'tag' then
    begin
      v_id := v_value::uuid;
    exception when others then
      return false;
    end;
    if v_op = 'has' then
      return exists (select 1 from contact_tags ct where ct.contact_id = p_contact.id and ct.tag_id = v_id);
    elsif v_op = 'has_not' then
      return not exists (select 1 from contact_tags ct where ct.contact_id = p_contact.id and ct.tag_id = v_id);
    end if;
    return false;

  elsif v_field = 'custom_field' then
    begin
      v_id := (p_cond->>'field_id')::uuid;
    exception when others then
      return false;
    end;
    select ccv.value into v_text
    from contact_custom_values ccv
    where ccv.contact_id = p_contact.id and ccv.custom_field_id = v_id;
    v_text := coalesce(btrim(v_text), '');
    return case v_op
      when 'is' then lower(v_text) = lower(btrim(coalesce(v_value, '')))
      when 'is_not' then lower(v_text) <> lower(btrim(coalesce(v_value, '')))
      when 'contains' then v_value is not null and v_value <> '' and position(lower(v_value) in lower(v_text)) > 0
      when 'is_empty' then v_text = ''
      when 'is_not_empty' then v_text <> ''
      else false
    end;

  elsif v_field in ('company', 'email', 'name') then
    v_text := coalesce(btrim(case v_field
      when 'company' then p_contact.company
      when 'email' then p_contact.email
      else p_contact.name end), '');
    return case v_op
      when 'is' then lower(v_text) = lower(btrim(coalesce(v_value, '')))
      when 'is_not' then lower(v_text) <> lower(btrim(coalesce(v_value, '')))
      when 'contains' then v_value is not null and v_value <> '' and position(lower(v_value) in lower(v_text)) > 0
      when 'is_empty' then v_text = ''
      when 'is_not_empty' then v_text <> ''
      else false
    end;

  elsif v_field = 'country' then
    return case v_op
      when 'is' then upper(coalesce(p_contact.country, '')) = upper(coalesce(v_value, ''))
      when 'is_not' then upper(coalesce(p_contact.country, '')) <> upper(coalesce(v_value, ''))
      else false
    end;

  elsif v_field = 'consent' then
    return case v_op
      when 'opted_in' then p_contact.opted_out_at is null
      when 'opted_out' then p_contact.opted_out_at is not null
      else false
    end;

  elsif v_field = 'created' then
    begin
      v_days := greatest(0, least(v_value::integer, 3650));
    exception when others then
      return false;
    end;
    return case v_op
      when 'within_days' then p_contact.created_at >= now() - make_interval(days => v_days)
      when 'older_than_days' then p_contact.created_at < now() - make_interval(days => v_days)
      else false
    end;

  elsif v_field = 'last_inbound' then
    begin
      v_days := greatest(0, least(v_value::integer, 3650));
    exception when others then
      return false;
    end;
    select max(c.last_inbound_at) into v_ts from conversations c where c.contact_id = p_contact.id;
    return case v_op
      when 'within_days' then v_ts is not null and v_ts >= now() - make_interval(days => v_days)
      when 'not_within_days' then v_ts is null or v_ts < now() - make_interval(days => v_days)
      else false
    end;

  elsif v_field = 'broadcast' then
    begin
      v_id := (p_cond->>'broadcast_id')::uuid;
    exception when others then
      return false;
    end;
    select br.status, br.button_text into v_status, v_button
    from broadcast_recipients br
    where br.broadcast_id = v_id and br.contact_id = p_contact.id
    order by br.created_at desc
    limit 1;
    if v_status is null then
      return v_op = 'not_sent';
    end if;
    return case v_op
      when 'received' then v_status in ('sent', 'delivered', 'read', 'replied')
      when 'not_read' then v_status in ('sent', 'delivered')
      when 'read' then v_status in ('read', 'replied')
      when 'read_no_reply' then v_status = 'read'
      when 'replied' then v_status = 'replied'
      when 'not_replied' then v_status in ('sent', 'delivered', 'read')
      when 'tapped' then v_button is not null
      when 'failed' then v_status = 'failed'
      else false
    end;
  elsif v_field = 'ad' then
    return case v_op
      when 'from_ad' then p_contact.ad_first is not null
      when 'not_from_ad' then p_contact.ad_first is null
      when 'ad_is' then v_value is not null and v_value <> '' and (
        coalesce(p_contact.ad_last->>'source_id', '') = btrim(v_value)
        or coalesce(p_contact.ad_first->>'source_id', '') = btrim(v_value)
        or position(lower(btrim(v_value)) in lower(coalesce(p_contact.ad_last->>'headline', ''))) > 0
        or position(lower(btrim(v_value)) in lower(coalesce(p_contact.ad_first->>'headline', ''))) > 0
      )
      else false
    end;
  end if;

  return false;
end;
$$;
