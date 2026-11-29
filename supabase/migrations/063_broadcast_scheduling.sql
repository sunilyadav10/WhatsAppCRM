-- ============================================================
-- 063: scheduled broadcasts
--
-- The wizard can now schedule a broadcast for a date and time. It
-- stores the broadcast as status 'scheduled' with `scheduled_at` and
-- all recipient rows (with frozen template values, migration 038).
-- The built-in scheduler (lib/scheduler) sends it when the time comes,
-- reusing the resume machinery from migration 038.
--
-- 1. `header_media_url` keeps the header image/video/document picked in
--    the wizard, so a scheduled or resumed send uses the same file as
--    an immediate one would. Null means "use the template's sample".
-- 2. A partial index makes the scheduler's once-a-minute lookup cheap.
--
-- Idempotent.
-- ============================================================

ALTER TABLE broadcasts
  ADD COLUMN IF NOT EXISTS header_media_url TEXT;

CREATE INDEX IF NOT EXISTS idx_broadcasts_scheduled_due
  ON broadcasts (scheduled_at)
  WHERE status = 'scheduled';
