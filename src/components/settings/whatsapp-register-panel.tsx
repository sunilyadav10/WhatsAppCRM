'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  CheckCircle2,
  Loader2,
  MessageSquareText,
  Phone,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/**
 * Guided Cloud API registration, following Meta's own sequence:
 *   1. free the number from the WhatsApp Business app (manual, on the phone)
 *   2. request a one-time code by SMS or voice call, and enter it
 *   3. set the two-step PIN and register
 * Every step talks to /api/whatsapp/config/registration, which reads
 * Meta's live state, so the panel always resumes at the right step.
 */

type Stage = 'verify' | 'register' | 'live';

type RegistrationState = {
  display_phone_number: string | null;
  verified_name: string | null;
  status: string | null;
  platform_type: string | null;
  code_verification_status: string | null;
  name_status: string | null;
  messaging_account_id: string | null;
  saved_account_id: string | null;
  stage: Stage;
};

type Props = {
  /** Called after a successful registration so the parent can reload the config. */
  onRegistered?: () => void;
};

const STEPS: Stage[] = ['verify', 'register', 'live'];

export function WhatsAppRegisterPanel({ onRegistered }: Props) {
  const t = useTranslations('Settings.whatsapp.registerPanel');
  const [state, setState] = useState<RegistrationState | null>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<null | 'sms' | 'voice' | 'verify' | 'register'>(null);
  const [codeSentBy, setCodeSentBy] = useState<'SMS' | 'VOICE' | null>(null);
  const [code, setCode] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Registered in this session: keep the panel up to show the success
  // state. Already live when loaded: nothing to do, so render nothing.
  const [justRegistered, setJustRegistered] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/whatsapp/config/registration');
      const data = await res.json();
      if (!res.ok) {
        setLoadError(data.error || t('loadFailed'));
        return;
      }
      setState(data.registration);
      setStage(data.registration.stage);
    } catch {
      setLoadError(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function post(body: Record<string, unknown>) {
    const res = await fetch('/api/whatsapp/config/registration', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, data };
  }

  async function sendCode(method: 'SMS' | 'VOICE') {
    setBusy(method === 'SMS' ? 'sms' : 'voice');
    setError(null);
    const { ok, data } = await post({ action: 'request_code', method });
    setBusy(null);
    if (!ok) {
      setError(data.error || t('genericError'));
      return;
    }
    setCodeSentBy(method);
    toast.success(method === 'SMS' ? t('codeSentSms') : t('codeSentVoice'));
  }

  async function confirmCode() {
    setBusy('verify');
    setError(null);
    const { ok, data } = await post({ action: 'verify_code', code });
    setBusy(null);
    if (!ok) {
      setError(data.error || t('genericError'));
      return;
    }
    setCode('');
    if (data.registration) setState(data.registration);
    setStage('register');
    toast.success(t('numberVerified'));
  }

  async function register() {
    setBusy('register');
    setError(null);
    const { ok, data } = await post({ action: 'register', pin });
    setBusy(null);
    if (!ok) {
      setError(data.error || t('genericError'));
      return;
    }
    setPin('');
    if (data.registration) setState(data.registration);
    setJustRegistered(true);
    setStage('live');
    if (data.subscribe_error) {
      toast.warning(data.subscribe_error, { duration: 10000 });
    } else {
      toast.success(t('registeredToast'));
    }
    onRegistered?.();
  }

  if (loading) {
    return (
      <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" />
        {t('checking')}
      </div>
    );
  }

  if (loadError || !state || !stage) {
    return (
      <div className="mt-3 flex items-center justify-between gap-2 rounded border border-border bg-card/60 px-3 py-2 text-xs">
        <span className="text-red-300">{loadError ?? t('loadFailed')}</span>
        <Button variant="ghost" size="sm" className="h-7" onClick={() => void load()}>
          <RefreshCw className="size-3.5" />
          {t('retry')}
        </Button>
      </div>
    );
  }

  if (stage === 'live' && !justRegistered) return null;

  const stepIndex = STEPS.indexOf(stage);

  return (
    <section
      aria-label={t('title')}
      className="mt-3 rounded-lg border border-border bg-card/70 p-4 space-y-4"
    >
      <header className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-foreground">{t('title')}</h3>
          <p className="text-xs text-muted-foreground">
            {state.display_phone_number ?? ''}
            {state.verified_name ? ` · ${state.verified_name}` : ''}
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 text-muted-foreground"
          onClick={() => void load()}
          aria-label={t('refresh')}
        >
          <RefreshCw className="size-3.5" />
        </Button>
      </header>

      {/* Meta's live view — the facts the steps below act on. */}
      <dl className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
        <StatusFact
          label={t('factConnection')}
          value={state.status ?? t('unknown')}
          good={state.status === 'CONNECTED'}
        />
        <StatusFact
          label={t('factPlatform')}
          value={state.platform_type ?? t('unknown')}
          good={state.platform_type === 'CLOUD_API'}
        />
        <StatusFact
          label={t('factVerification')}
          value={state.code_verification_status ?? t('unknown')}
          good={state.code_verification_status === 'VERIFIED' || stage === 'live'}
        />
      </dl>

      {/* Stepper */}
      <ol className="flex items-center gap-2 text-[11px]" aria-label={t('progress')}>
        {STEPS.map((s, i) => {
          const done = i < stepIndex || stage === 'live';
          const current = i === stepIndex && stage !== 'live';
          return (
            <li key={s} className="flex items-center gap-2 flex-1 min-w-0">
              <span
                className={
                  'flex size-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold ' +
                  (done
                    ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                    : current
                      ? 'border-amber-400 bg-amber-400/15 text-amber-200'
                      : 'border-border text-muted-foreground')
                }
                aria-current={current ? 'step' : undefined}
              >
                {done ? <CheckCircle2 className="size-3" /> : i + 1}
              </span>
              <span className={'truncate ' + (current ? 'text-foreground font-medium' : 'text-muted-foreground')}>
                {t(`step_${s}`)}
              </span>
              {i < STEPS.length - 1 && <span className="h-px flex-1 bg-border" aria-hidden />}
            </li>
          );
        })}
      </ol>

      {stage === 'verify' && (
        <div className="space-y-3">
          <div className="flex gap-2 rounded border border-amber-700/40 bg-amber-950/20 px-3 py-2 text-xs text-amber-100">
            <Smartphone className="size-4 shrink-0 text-amber-300 mt-0.5" />
            <p>{t('appWarning')}</p>
          </div>
          <p className="text-xs text-muted-foreground">{t('verifyIntro')}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void sendCode('SMS')} disabled={busy !== null}>
              {busy === 'sms' ? <Loader2 className="size-3.5 animate-spin" /> : <MessageSquareText className="size-3.5" />}
              {codeSentBy === 'SMS' ? t('resendSms') : t('sendSms')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void sendCode('VOICE')}
              disabled={busy !== null}
            >
              {busy === 'voice' ? <Loader2 className="size-3.5 animate-spin" /> : <Phone className="size-3.5" />}
              {t('sendVoice')}
            </Button>
          </div>
          {codeSentBy && (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                void confirmCode();
              }}
            >
              <Label htmlFor="wa-verify-code" className="text-muted-foreground text-xs">
                {t('codeLabel')}
              </Label>
              <div className="flex gap-2">
                <Input
                  id="wa-verify-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="123456"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  className="w-32 bg-muted border-border text-foreground tracking-[0.3em] font-mono"
                />
                <Button type="submit" size="sm" disabled={code.length !== 6 || busy !== null}>
                  {busy === 'verify' ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
                  {t('confirmCode')}
                </Button>
              </div>
            </form>
          )}
          <button
            type="button"
            className="text-[11px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
            onClick={() => {
              setError(null);
              setStage('register');
            }}
          >
            {t('skipVerify')}
          </button>
        </div>
      )}

      {stage === 'register' && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void register();
          }}
        >
          <p className="text-xs text-muted-foreground">{t('registerIntro')}</p>
          <Label htmlFor="wa-register-pin" className="text-muted-foreground text-xs">
            {t('pinLabel')}
          </Label>
          <div className="flex gap-2">
            <Input
              id="wa-register-pin"
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              maxLength={6}
              placeholder="••••••"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              className="w-32 bg-muted border-border text-foreground tracking-[0.3em] font-mono"
            />
            <Button type="submit" size="sm" disabled={pin.length !== 6 || busy !== null}>
              {busy === 'register' ? <Loader2 className="size-3.5 animate-spin" /> : <ShieldCheck className="size-3.5" />}
              {t('registerButton')}
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground">{t('pinHint')}</p>
          {state.code_verification_status !== 'VERIFIED' && (
            <button
              type="button"
              className="text-[11px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
              onClick={() => {
                setError(null);
                setStage('verify');
              }}
            >
              {t('backToVerify')}
            </button>
          )}
        </form>
      )}

      {stage === 'live' && (
        <div className="flex items-start gap-2 text-xs text-emerald-200">
          <CheckCircle2 className="size-4 shrink-0 text-emerald-400" />
          <p>{t('liveText')}</p>
        </div>
      )}

      {error && (
        <p role="alert" className="text-xs text-red-300">
          {error}
        </p>
      )}
    </section>
  );
}

function StatusFact({ label, value, good }: { label: string; value: string; good: boolean }) {
  return (
    <div className="rounded border border-border bg-muted/40 px-2.5 py-1.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={'font-mono font-medium ' + (good ? 'text-emerald-300' : 'text-amber-300')}>{value}</dd>
    </div>
  );
}
