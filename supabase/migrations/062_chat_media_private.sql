-- ============================================================
-- 062: make the chat-media bucket private
--
-- Customer photos, PDFs and voice notes were reachable by anyone who
-- had (or guessed) a file's link, because the bucket was public so
-- Meta could fetch outbound attachments. The app now hands Meta a
-- short-lived signed link at send time (lib/storage/sign-chat-media.ts)
-- and shows files to signed-in members through
-- /api/storage/chat-media/<path>, so the bucket no longer needs to be
-- public.
--
-- Reads stay governed by the existing member-only SELECT policy
-- "Members can read chat media" (migration 043). Writes are unchanged.
--
-- Rows keep the old /object/public/ addresses as stable identifiers;
-- the app rewrites them before use, so no data migration is needed.
--
-- Deploy the app code BEFORE applying this migration: older code sends
-- the raw public address to Meta, which stops working once the bucket
-- is private.
-- ============================================================

UPDATE storage.buckets
SET public = false
WHERE id = 'chat-media';
