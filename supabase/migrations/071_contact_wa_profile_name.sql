-- ============================================================
-- 071_contact_wa_profile_name
--
-- Keeps the name WhatsApp reports for a contact apart from the name
-- the team sees. `contacts.name` can now be set by hand and is no
-- longer overwritten by the next inbound message; the WhatsApp
-- profile name lives in `wa_profile_name` and is shown as secondary
-- information. No backfill: existing names are kept as they are and
-- the WhatsApp name fills in on the next inbound message. Idempotent,
-- additive.
-- ============================================================

alter table public.contacts
  add column if not exists wa_profile_name text;

