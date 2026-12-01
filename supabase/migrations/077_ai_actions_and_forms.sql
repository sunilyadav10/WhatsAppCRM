-- ============================================================
-- 077: AI assistant actions and WhatsApp forms
--
-- AI assistant actions:
--   * ai_configs.agent_actions: what the auto-reply assistant may do
--     besides replying (read the customer record, tag, pass to a team,
--     close the chat). Empty by default, so nothing changes until an
--     admin switches an action on in Settings > AI.
--
-- WhatsApp forms (Meta WhatsApp Flows):
--   * whatsapp_form_sends: one row per form sent from the inbox, with
--     the token Meta echoes back and the customer's answers. Written
--     only by the server (service role); members of the account read.
-- ============================================================

alter table public.ai_configs
  add column if not exists agent_actions text[] not null default '{}';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ai_configs_agent_actions_known') then
    alter table public.ai_configs
      add constraint ai_configs_agent_actions_known
      check (agent_actions <@ array['contact_details', 'add_tag', 'route_team', 'close_chat']::text[]);
  end if;
end $$;

create table if not exists public.whatsapp_form_sends (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  flow_id text not null check (flow_id ~ '^[0-9]{1,32}$'),
  flow_name text not null check (char_length(flow_name) between 1 and 200),
  flow_token text not null unique check (flow_token ~ '^form_[a-f0-9]{32}$'),
  message_id uuid references public.messages(id) on delete set null,
  sent_by uuid,
  status text not null default 'sent' check (status in ('sent', 'answered')),
  answers jsonb,
  answered_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists whatsapp_form_sends_conversation_idx
  on public.whatsapp_form_sends (conversation_id, created_at desc);
create index if not exists whatsapp_form_sends_account_idx
  on public.whatsapp_form_sends (account_id, created_at desc);

alter table public.whatsapp_form_sends enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'whatsapp_form_sends' and policyname = 'whatsapp_form_sends_select'
  ) then
    create policy whatsapp_form_sends_select on public.whatsapp_form_sends
      for select to authenticated
      using (public.is_account_member(account_id));
  end if;
end $$;

revoke insert, update, delete on public.whatsapp_form_sends from anon, authenticated;

-- Two-step sign-in guard (migration 076) for the new table.
select public.ensure_mfa_guard();
