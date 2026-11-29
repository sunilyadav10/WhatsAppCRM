-- Welcome email bookkeeping (dedicated email sender).
--
-- profiles.welcome_email_sent_at is claimed atomically by
-- /auth/callback (UPDATE ... WHERE welcome_email_sent_at IS NULL) so a
-- person is welcomed exactly once. Everyone who already exists is
-- back-filled, so only people who sign up from now on get one.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS welcome_email_sent_at timestamptz;

UPDATE public.profiles
   SET welcome_email_sent_at = now()
 WHERE welcome_email_sent_at IS NULL;

-- Members can update their own profile row; stop them resetting the
-- flag to re-trigger the email. Same function as migration 055, with
-- the extra column check.
CREATE OR REPLACE FUNCTION public.enforce_profile_privilege_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user <> 'authenticated' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    RAISE EXCEPTION
      'profiles are created by the signup trigger; they cannot be inserted directly'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NEW.account_role IS DISTINCT FROM OLD.account_role
     OR NEW.account_id IS DISTINCT FROM OLD.account_id
  THEN
    RAISE EXCEPTION
      'account_role and account_id cannot be changed directly; use the account member/invitation RPCs'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NEW.welcome_email_sent_at IS DISTINCT FROM OLD.welcome_email_sent_at THEN
    RAISE EXCEPTION
      'welcome_email_sent_at is managed by the server'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.enforce_profile_privilege_columns() OWNER TO postgres;
