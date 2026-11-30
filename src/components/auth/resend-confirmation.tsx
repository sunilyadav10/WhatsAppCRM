'use client';

// ============================================================
// "Resend confirmation email" with a cooldown, for the sign-up success
// screen and for a sign-in blocked by an unconfirmed email. Uses
// Supabase's own resend, so the email and the verification link are
// exactly the ones Supabase sends at sign-up.
// ============================================================

import { useEffect, useState } from 'react';
import { Loader2, MailCheck, RotateCw } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { authErrorKey } from '@/lib/auth/auth-errors';
import { createClient } from '@/lib/supabase/client';

const COOLDOWN_SECONDS = 60;

export function ResendConfirmation({
  email,
  next,
  startWithCooldown = false,
}: {
  email: string;
  /** Where the confirmed user should land, e.g. /dashboard or /join/<token>. */
  next: string;
  startWithCooldown?: boolean;
}) {
  const t = useTranslations('AuthEmail');
  const [left, setLeft] = useState(startWithCooldown ? COOLDOWN_SECONDS : 0);
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<'sent' | 'error' | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    if (left <= 0) return;
    const id = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(id);
  }, [left]);

  async function resend() {
    setSending(true);
    setStatus(null);
    const { error } = await createClient().auth.resend({
      type: 'signup',
      email,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
      },
    });
    setSending(false);
    if (error) {
      const key = authErrorKey(error);
      setStatus('error');
      setErrorText(key ? t(`errors.${key}`) : error.message);
      if (key === 'rateLimited') setLeft(COOLDOWN_SECONDS);
      return;
    }
    setStatus('sent');
    setLeft(COOLDOWN_SECONDS);
  }

  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="outline"
        className="w-full"
        onClick={() => void resend()}
        disabled={sending || left > 0 || !email}
      >
        {sending ? <Loader2 className="size-4 animate-spin" /> : <RotateCw className="size-4" />}
        {left > 0 ? t('resendIn', { seconds: left }) : t('resend')}
      </Button>
      <p aria-live="polite" className="min-h-4 text-center text-xs">
        {status === 'sent' && (
          <span className="inline-flex items-center gap-1 text-primary">
            <MailCheck className="size-3.5" aria-hidden /> {t('resent', { email })}
          </span>
        )}
        {status === 'error' && <span className="text-destructive">{errorText}</span>}
      </p>
    </div>
  );
}
