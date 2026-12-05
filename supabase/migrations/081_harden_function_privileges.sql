-- ============================================================
-- 081: tighten EXECUTE on public functions (security review 2026-12-05)
--
-- Supabase gives every new function EXECUTE to PUBLIC, anon and
-- authenticated. That let a signed-out visitor call SECURITY DEFINER
-- functions through /rest/v1/rpc. None of these changes alter what
-- the app does:
--
--   1. Trigger / event-trigger functions: nobody needs to call them
--      directly. Postgres does not check EXECUTE when a trigger fires,
--      so revoking it from client roles is safe.
--   2. RPCs used only by signed-in users or the service role: revoke
--      from anon (and PUBLIC), keep authenticated + service_role.
--      peek_invitation stays open to anon (the /join page uses it
--      before sign-in). is_account_member / mfa_satisfied stay as they
--      are because RLS policies call them.
--   3. Pin search_path on the four functions the advisor flagged.
-- ============================================================

-- 3. search_path
alter function public.update_ai_knowledge_documents_updated_at() set search_path = public, pg_temp;
alter function public.update_updated_at_column()                 set search_path = public, pg_temp;
alter function public.update_ai_configs_updated_at()             set search_path = public, pg_temp;
alter function public._bcast_cols_for_status(text)               set search_path = public, pg_temp;

-- 1. Trigger functions: client roles never call these.
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prorettype in ('trigger'::regtype, 'event_trigger'::regtype)
      and not exists (
        select 1 from pg_depend d
        where d.objid = p.oid and d.deptype = 'e'
      )
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- 2. Signed-in / server-only RPCs: no anonymous access.
do $$
declare
  sig text;
begin
  foreach sig in array array[
    'public.redeem_invitation(text)',
    'public.remove_account_member(uuid)',
    'public.set_member_role(uuid, public.account_role_enum)',
    'public.transfer_account_ownership(uuid)',
    'public.touch_presence(text)',
    'public.filter_contacts_by_tags(uuid[], text, integer, integer)',
    'public.match_ai_knowledge_fts(uuid, text, integer)',
    'public.match_ai_knowledge_semantic(uuid, text, integer)',
    'public.country_from_phone(text)',
    'public._bcast_cols_for_status(text)'
  ]
  loop
    execute format('revoke execute on function %s from public, anon', sig);
    execute format('grant execute on function %s to authenticated, service_role', sig);
  end loop;
end $$;
