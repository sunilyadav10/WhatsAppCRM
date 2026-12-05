-- ============================================================
-- 082: fix activity_contacts() on contact edits
--
-- `v_changed || 'name'` with v_changed text[] makes Postgres read the
-- untyped literal as an array ("malformed array literal"), so every
-- UPDATE that changed name/email/phone/company/country raised and the
-- edit was rolled back. Found during the 2026-12-05 security review.
-- array_append() states the intent unambiguously.
-- ============================================================

create or replace function public.activity_contacts()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_changed text[] := '{}';
begin
  if tg_op = 'INSERT' then
    perform record_activity(new.account_id, 'contact.created', 'contact', new.id, coalesce(nullif(new.name, ''), new.phone), '{}'::jsonb);
    return new;
  elsif tg_op = 'UPDATE' then
    if new.name is distinct from old.name then v_changed := array_append(v_changed, 'name'); end if;
    if new.email is distinct from old.email then v_changed := array_append(v_changed, 'email'); end if;
    if new.phone is distinct from old.phone then v_changed := array_append(v_changed, 'phone'); end if;
    if new.company is distinct from old.company then v_changed := array_append(v_changed, 'company'); end if;
    if new.country is distinct from old.country then v_changed := array_append(v_changed, 'country'); end if;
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
$function$;

revoke execute on function public.activity_contacts() from public, anon, authenticated;
grant execute on function public.activity_contacts() to service_role;
