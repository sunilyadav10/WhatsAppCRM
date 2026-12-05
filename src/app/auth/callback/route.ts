// ============================================================
// GET /auth/callback — where every link Supabase emails on our behalf
// lands (email confirmation after sign-up, password reset, invite,
// magic link).
//
// Before this route existed, the password-reset email pointed here
// and 404'd (issue #592) — anyone who forgot their password was locked
// out. Sign-up relied on Supabase's default redirect (the Site URL),
// which on a mis-configured or self-hosted instance is
// `http://localhost:3000` (issue #595), and even when correct dropped
// the user on `/` with an unexchanged `?code=` that the root redirect
// discarded — so they had to sign in again after verifying.
//
// Flow:
//   1. `?error=...`         → Supabase already rejected the link
//                             (expired / used). Send to /login with a
//                             reason it can explain.
//   2. `?code=...`          → PKCE exchange (default email templates).
//      `?token_hash=&type=` → verifyOtp (templates using {{ .TokenHash }}).
//   3. success              → 303 to the validated `next` path
//                             (/dashboard, /reset-password, /join/<t>).
//      failure              → 303 to /login?error=link_invalid.
//
// The session cookies are written by `@supabase/ssr` through the
// server client's cookie adapter, so the redirected-to page (and the
// middleware in front of it) sees the user signed in.
//
// `Location` is emitted as a relative path on purpose — see
// `relativeRedirect` for the reverse-proxy reasoning.
// ============================================================

import { runAfterResponse } from '@/lib/runtime/after-response';
import { createClient } from '@/lib/supabase/server';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { publicBaseUrl, sendWelcomeEmailOnce } from '@/lib/email/welcome';
import {
  loginFailurePath,
  parseEmailLink,
  parseSupabaseError,
  relativeRedirect,
  safeNextPath,
} from '@/lib/auth/callback';

// Session exchange is per-request by definition; never prerender.
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const next = safeNextPath(searchParams.get('next'));

  const upstreamError = parseSupabaseError(searchParams);
  if (upstreamError) {
    return relativeRedirect(loginFailurePath(upstreamError));
  }

  const link = parseEmailLink(searchParams);
  if (!link) {
    return relativeRedirect(loginFailurePath('link_invalid'));
  }

  const supabase = await createClient();
  const { data, error } =
    link.kind === 'code'
      ? await supabase.auth.exchangeCodeForSession(link.code)
      : await supabase.auth.verifyOtp({
          type: link.type,
          token_hash: link.tokenHash,
        });

  if (error) {
    // Most common cause in practice: the PKCE code verifier cookie is
    // missing because the link was opened in a different browser than
    // the one that requested it. The email itself was still verified
    // by Supabase, so /login's message tells the user to just sign in.
    console.warn('[GET /auth/callback] session exchange failed:', {
      kind: link.kind,
      message: error.message,
    });
    return relativeRedirect(loginFailurePath('link_invalid'));
  }

  // Welcome email, once per person, after the response is sent so
  // the redirect is never held up by the mail provider (inline on
  // Cloud Run, see runAfterResponse).
  const user = data?.user;
  if (user && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const baseUrl = publicBaseUrl(request);
    await runAfterResponse(async () => {
      try {
        await sendWelcomeEmailOnce(
          supabaseAdmin(),
          {
            userId: user.id,
            email: user.email,
            name: (user.user_metadata?.full_name as string | undefined) ?? null,
          },
          baseUrl,
        );
      } catch (err) {
        console.error('[GET /auth/callback] welcome email failed:', err);
      }
    });
  }

  return relativeRedirect(next);
}
