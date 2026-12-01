-- ============================================================
-- 074_segments_retarget_reports
--
-- 1. Saved segments. A segment is a named set of rules over contacts
--    ("tag is VIP and country is India", "any of: opted out, no
--    message in 90 days"). Rules are evaluated in the database by
--    contact_matches_segment(), so the Contacts list, the broadcast
--    audience and its count always agree.
--
-- 2. Retargeting by result. A rule can pick contacts by what they did
--    with an earlier broadcast: did not read, read but did not reply,
--    replied, tapped a button, or failed.
--
-- 3. Richer broadcast reports. broadcast_recipients.button_text keeps
--    the quick-reply button a customer tapped. accounts.message_cost_*
--    hold what the business pays Meta per delivered template message
--    in each category, for an estimated campaign cost.
--
-- Functions run as the caller (SECURITY INVOKER), so the existing RLS
-- on contacts and related tables scopes every result to the account.
-- Idempotent. Next migration: 075.
-- ============================================================

create table if not exists public.segments (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  rules jsonb not null default '{"match":"all","conditions":[]}'::jsonb
    check (jsonb_typeof(rules) = 'object'),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists segments_account_name_unique
  on public.segments (account_id, lower(btrim(name)));

alter table public.segments enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'segments' and policyname = 'segments_select') then
    create policy segments_select on public.segments for select using (is_account_member(account_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'segments' and policyname = 'segments_insert') then
    create policy segments_insert on public.segments for insert with check (is_account_member(account_id, 'agent'));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'segments' and policyname = 'segments_update') then
    create policy segments_update on public.segments for update
      using (is_account_member(account_id, 'agent'))
      with check (is_account_member(account_id, 'agent'));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'segments' and policyname = 'segments_delete') then
    create policy segments_delete on public.segments for delete using (is_account_member(account_id, 'agent'));
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_trigger where tgname = 'segments_set_updated_at' and tgrelid = 'public.segments'::regclass
  ) and exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'update_updated_at_column'
  ) then
    create trigger segments_set_updated_at
      before update on public.segments
      for each row execute function public.update_updated_at_column();
  end if;
end $$;

alter table public.broadcast_recipients
  add column if not exists button_text text;

alter table public.accounts
  add column if not exists message_cost_marketing numeric(10, 4) check (message_cost_marketing is null or message_cost_marketing >= 0),
  add column if not exists message_cost_utility numeric(10, 4) check (message_cost_utility is null or message_cost_utility >= 0),
  add column if not exists message_cost_authentication numeric(10, 4) check (message_cost_authentication is null or message_cost_authentication >= 0);

-- One rule against one contact. Unknown fields or operators match
-- nothing, so a rule saved by a newer version never widens an audience.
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
  end if;

  return false;
end;
$$;

-- A whole segment: every rule ("all") or at least one ("any"). A
-- segment with no rules matches every contact.
create or replace function public.contact_matches_segment(p_contact public.contacts, p_rules jsonb)
returns boolean
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_cond jsonb;
  v_any boolean := coalesce(p_rules->>'match', 'all') = 'any';
  v_count integer := 0;
begin
  for v_cond in select * from jsonb_array_elements(coalesce(p_rules->'conditions', '[]'::jsonb))
  loop
    v_count := v_count + 1;
    if public.contact_matches_rule(p_contact, v_cond) then
      if v_any then
        return true;
      end if;
    elsif not v_any then
      return false;
    end if;
  end loop;
  return v_count = 0 or not v_any;
end;
$$;

-- Page through a segment for the Contacts list, with the same search
-- as the list and a windowed total.
create or replace function public.filter_contacts_by_segment(
  p_rules jsonb,
  p_search text default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (contact public.contacts, total_count bigint)
language sql
stable
security invoker
set search_path = public
as $$
  with matched as (
    select c.id, c.created_at
    from contacts c
    where public.contact_matches_segment(c, p_rules)
      and (
        p_search is null
        or c.name ilike '%' || p_search || '%'
        or c.phone ilike '%' || p_search || '%'
        or c.email ilike '%' || p_search || '%'
      )
  ),
  page as (
    select id, count(*) over () as total_count
    from matched
    order by created_at desc, id
    limit greatest(0, least(coalesce(p_limit, 25), 1000)) offset greatest(0, coalesce(p_offset, 0))
  )
  select c as contact, page.total_count
  from page
  join contacts c on c.id = page.id
  order by c.created_at desc, c.id;
$$;

-- Ids in a segment, paged, for building a broadcast audience.
create or replace function public.segment_contact_ids(
  p_rules jsonb,
  p_limit integer default 1000,
  p_offset integer default 0
)
returns table (id uuid)
language sql
stable
security invoker
set search_path = public
as $$
  select c.id
  from contacts c
  where public.contact_matches_segment(c, p_rules)
  order by c.id
  limit greatest(0, least(coalesce(p_limit, 1000), 5000)) offset greatest(0, coalesce(p_offset, 0));
$$;

create or replace function public.count_segment_contacts(p_rules jsonb)
returns bigint
language sql
stable
security invoker
set search_path = public
as $$
  select count(*) from contacts c where public.contact_matches_segment(c, p_rules);
$$;

revoke all on function public.contact_matches_rule(public.contacts, jsonb) from public, anon;
revoke all on function public.contact_matches_segment(public.contacts, jsonb) from public, anon;
revoke all on function public.filter_contacts_by_segment(jsonb, text, integer, integer) from public, anon;
revoke all on function public.segment_contact_ids(jsonb, integer, integer) from public, anon;
revoke all on function public.count_segment_contacts(jsonb) from public, anon;
grant execute on function public.contact_matches_rule(public.contacts, jsonb) to authenticated, service_role;
grant execute on function public.contact_matches_segment(public.contacts, jsonb) to authenticated, service_role;
grant execute on function public.filter_contacts_by_segment(jsonb, text, integer, integer) to authenticated, service_role;
grant execute on function public.segment_contact_ids(jsonb, integer, integer) to authenticated, service_role;
grant execute on function public.count_segment_contacts(jsonb) to authenticated, service_role;

-- Report numbers for one broadcast in a single call: tapped buttons
-- and failure reasons, grouped.
create or replace function public.broadcast_report(p_broadcast_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select jsonb_build_object(
    'buttons', coalesce((
      select jsonb_agg(jsonb_build_object('text', button_text, 'count', n) order by n desc)
      from (
        select button_text, count(*) as n
        from broadcast_recipients
        where broadcast_id = p_broadcast_id and button_text is not null
        group by button_text
      ) b
    ), '[]'::jsonb),
    'failures', coalesce((
      select jsonb_agg(jsonb_build_object('reason', reason, 'count', n) order by n desc)
      from (
        select coalesce(nullif(btrim(error_message), ''), 'Unknown') as reason, count(*) as n
        from broadcast_recipients
        where broadcast_id = p_broadcast_id and status = 'failed'
        group by 1
      ) f
    ), '[]'::jsonb),
    'tapped', (
      select count(*) from broadcast_recipients
      where broadcast_id = p_broadcast_id and button_text is not null
    )
  );
$$;

revoke all on function public.broadcast_report(uuid) from public, anon;
grant execute on function public.broadcast_report(uuid) to authenticated, service_role;
