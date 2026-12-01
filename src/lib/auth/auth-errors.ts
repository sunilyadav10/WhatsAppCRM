// ============================================================
// Friendly wording for Supabase Auth errors on the sign-in and sign-up
// pages. Supabase returns terse English messages ("Invalid login
// credentials", "Email not confirmed") that also do not follow the app
// locale, so map the known codes to message keys and keep the raw text
// only as a last resort.
// ============================================================

export type AuthErrorKey =
  | 'invalidCredentials'
  | 'emailNotConfirmed'
  | 'rateLimited'
  | 'weakPassword'
  | 'emailInvalid'
  | 'userExists'
  | 'signupDisabled'
  | 'network';

interface AuthErrorLike {
  code?: string | null;
  message?: string | null;
  status?: number | null;
  name?: string | null;
}

export function authErrorKey(err: AuthErrorLike | null | undefined): AuthErrorKey | null {
  if (!err) return null;
  const code = (err.code ?? '').toLowerCase();
  const msg = (err.message ?? '').toLowerCase();

  if (code === 'invalid_credentials' || msg.includes('invalid login credentials')) return 'invalidCredentials';
  if (code === 'email_not_confirmed' || msg.includes('email not confirmed')) return 'emailNotConfirmed';
  if (
    code.startsWith('over_') ||
    err.status === 429 ||
    msg.includes('rate limit') ||
    msg.includes('security purposes')
  ) {
    return 'rateLimited';
  }
  if (code === 'weak_password' || msg.includes('password should')) return 'weakPassword';
  if (code === 'email_address_invalid' || msg.includes('invalid format') || (msg.includes('email address') && msg.includes('invalid'))) {
    return 'emailInvalid';
  }
  if (code === 'user_already_exists' || code === 'email_exists' || msg.includes('already registered')) return 'userExists';
  if (code === 'signup_disabled' || msg.includes('signups not allowed')) return 'signupDisabled';
  if (err.name === 'AuthRetryableFetchError' || msg.includes('failed to fetch')) return 'network';
  return null;
}
