/**
 * Two-step sign-in (Supabase MFA with an authenticator app).
 *
 * A person who turned it on has a verified TOTP factor. After the
 * password step their session is at assurance level aal1; it reaches
 * aal2 once they enter a code. Until then the proxy sends every page to
 * /login/verify and the database refuses their queries (migration 076).
 */

export const VERIFY_PATH = '/login/verify';

interface FactorLike {
  status?: string;
  factor_type?: string;
}

export function hasVerifiedFactor(user: { factors?: FactorLike[] | null } | null | undefined): boolean {
  return !!user?.factors?.some((f) => f.status === 'verified');
}

/** The `aal` claim of an access token, without verifying it. */
export function tokenAal(token: string | null | undefined): string | null {
  if (!token) return null;
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '='));
    const aal = (JSON.parse(json) as { aal?: unknown }).aal;
    return typeof aal === 'string' ? aal : null;
  } catch {
    return null;
  }
}

/** True when the person has two-step on but this session has not passed it. */
export function twoStepPending(
  user: { factors?: FactorLike[] | null } | null | undefined,
  accessToken: string | null | undefined,
): boolean {
  return hasVerifiedFactor(user) && tokenAal(accessToken) !== 'aal2';
}

/** Where to go after the code: only a path on this site. */
export function safeNext(next: string | null | undefined, fallback = '/dashboard'): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return fallback;
  if (next.startsWith(VERIFY_PATH) || next.startsWith('/login')) return fallback;
  return next;
}

/** Codes from authenticator apps are six digits; spaces are allowed while typing. */
export function cleanCode(input: string): string {
  return input.replace(/\D/g, '').slice(0, 6);
}
