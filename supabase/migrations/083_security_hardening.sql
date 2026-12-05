-- ============================================================
-- 083: Database security hardening, part 2 (Supabase advisors, 2026-12-05)
--
-- Sections 1-3 repeat 081 (both ran on the live database the same
-- day; every statement is safe to run twice). New here: 4, 5, 6.
--
-- Nothing here changes what a signed-in person can see or do in the
-- app. It closes side doors that the REST API left open:
--
--   1. Trigger functions are no longer callable as /rest/v1/rpc/...
--      Triggers still fire: Postgres checks EXECUTE only when a
--      trigger is created, never when it runs.
--   2. Functions that only make sense for a signed-in person are no
--      longer callable without signing in (anon). peek_invitation stays
--      open because the invite page calls it before sign-in, and
--      is_account_member stays open because RLS policies call it.
--   3. Trigger helpers get a fixed search_path.
--   4. Member, ownership, invitation, flow-save and report functions
--      refuse a session that has only passed the password step when
--      the person has two-step sign-in set up. Tables already refuse
--      such a session (migration 076); these SECURITY DEFINER functions
--      skipped that check because they bypass RLS.
--   5. Seven RLS policies read auth.uid() once per query instead of
--      once per row (same rule, faster).
--   6. The duplicate whatsapp_config(account_id) index is removed.
-- ============================================================

-- 1. Trigger and event-trigger functions: not callable through the API.
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prorettype in ('trigger'::regtype, 'event_trigger'::regtype)
      and not exists (
        select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e'
      )
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- 2. Signed-in only functions: remove anon (and the PUBLIC default),
--    keep signed-in users and the server.
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.redeem_invitation(text)',
    'public.remove_account_member(uuid)',
    'public.set_member_role(uuid, public.account_role_enum)',
    'public.transfer_account_ownership(uuid)',
    'public.touch_presence(text)',
    'public.filter_contacts_by_tags(uuid[], text, integer, integer)',
    'public.match_ai_knowledge_fts(uuid, text, integer)',
    'public.match_ai_knowledge_semantic(uuid, text, integer)',
    'public._bcast_cols_for_status(text)',
    'public.country_from_phone(text)'
  ]
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

-- 3. Fixed search_path for trigger helpers.
alter function public.update_updated_at_column() set search_path = '';
alter function public.update_ai_configs_updated_at() set search_path = '';
alter function public.update_ai_knowledge_documents_updated_at() set search_path = '';
alter function public._bcast_cols_for_status(text) set search_path = '';

-- 4. Two-step check inside SECURITY DEFINER functions people call.
--    The check goes first in each function body. Existing owners,
--    grants and settings are kept (CREATE OR REPLACE).
do $$
declare
  f text;
  def text;
  patched text;
  guard constant text :=
    E'\n  IF NOT public.mfa_satisfied() THEN\n'
    '    RAISE EXCEPTION ''Two-step sign-in needed'' USING ERRCODE = ''42501'';\n'
    '  END IF;';
begin
  foreach f in array array[
    'public.set_member_role(uuid, public.account_role_enum)',
    'public.remove_account_member(uuid)',
    'public.transfer_account_ownership(uuid)',
    'public.redeem_invitation(text)',
    'public.replace_flow_nodes(uuid, jsonb)',
    'public.agent_report(integer, text)',
    'public.dashboard_overview(integer, text)'
  ]
  loop
    def := pg_get_functiondef(f::regprocedure);
    if position('mfa_satisfied()' in def) > 0 then
      continue; -- already guarded
    end if;
    -- First BEGIN after the body opens is the function's main block.
    patched := regexp_replace(def, '(\$function\$.*?\mbegin\M)', '\1' || guard, 'i');
    if patched = def then
      raise exception 'Could not add the two-step check to %', f;
    end if;
    execute patched;
  end loop;
end $$;

-- 5. RLS policies: evaluate auth.uid() once per statement.
alter policy profiles_select on public.profiles
  using (((select auth.uid()) = user_id) or is_account_member(account_id));
alter policy profiles_update on public.profiles
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter policy notifications_select on public.notifications
  using ((select auth.uid()) = user_id);
alter policy notifications_update on public.notifications
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

alter policy conversation_notes_delete on public.conversation_notes
  using (
    ((author_id = (select auth.uid())) and is_account_member(account_id, 'agent'::account_role_enum))
    or is_account_member(account_id, 'admin'::account_role_enum)
  );
alter policy conversation_notes_insert on public.conversation_notes
  with check (
    is_account_member(account_id, 'agent'::account_role_enum)
    and author_id = (select auth.uid())
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_notes.conversation_id
        and c.account_id = conversation_notes.account_id
    )
  );
alter policy conversation_notes_update on public.conversation_notes
  using ((author_id = (select auth.uid())) and is_account_member(account_id, 'agent'::account_role_enum))
  with check ((author_id = (select auth.uid())) and is_account_member(account_id, 'agent'::account_role_enum));

-- 6. Duplicate index (078 added whatsapp_config_account_idx, same as
--    017's idx_whatsapp_config_account).
drop index if exists public.idx_whatsapp_config_account;
