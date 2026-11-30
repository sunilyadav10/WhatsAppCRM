import { describe, expect, it } from 'vitest';

import { authErrorKey } from './auth-errors';

describe('authErrorKey', () => {
  it('maps Supabase codes', () => {
    expect(authErrorKey({ code: 'invalid_credentials' })).toBe('invalidCredentials');
    expect(authErrorKey({ code: 'email_not_confirmed' })).toBe('emailNotConfirmed');
    expect(authErrorKey({ code: 'over_email_send_rate_limit' })).toBe('rateLimited');
    expect(authErrorKey({ code: 'weak_password' })).toBe('weakPassword');
    expect(authErrorKey({ code: 'user_already_exists' })).toBe('userExists');
    expect(authErrorKey({ code: 'signup_disabled' })).toBe('signupDisabled');
  });

  it('falls back to message text', () => {
    expect(authErrorKey({ message: 'Invalid login credentials' })).toBe('invalidCredentials');
    expect(authErrorKey({ message: 'For security purposes, you can only request this after 42 seconds.' })).toBe('rateLimited');
    expect(authErrorKey({ name: 'AuthRetryableFetchError', message: 'Failed to fetch' })).toBe('network');
  });

  it('returns null for unknown errors', () => {
    expect(authErrorKey({ message: 'Something odd' })).toBeNull();
    expect(authErrorKey(null)).toBeNull();
  });
});
