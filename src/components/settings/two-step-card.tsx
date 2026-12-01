'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { Copy, KeyRound, Loader2, LogOut, ShieldCheck, ShieldOff, Smartphone, Trash2 } from 'lucide-react';

import { createClient } from '@/lib/supabase/client';
import { cleanCode } from '@/lib/auth/two-step';
import { useAuth } from '@/hooks/use-auth';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

interface Factor {
  id: string;
  friendly_name?: string | null;
  created_at: string;
  status: string;
}

async function loadFactors(): Promise<Factor[]> {
  const { data } = await createClient().auth.mfa.listFactors();
  return ((data?.totp ?? []) as Factor[]).filter((f) => f.status === 'verified');
}

/**
 * Pair an authenticator app: scan the QR code (or type the key), then
 * enter one code to confirm. The pairing is thrown away if cancelled.
 */
export function TwoStepSetup({ onDone, onCancel }: { onDone: () => void; onCancel?: () => void }) {
  const t = useTranslations('TwoStep.setup');
  const [enrolment, setEnrolment] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    const supabase = createClient();
    // Clear half-finished pairings from earlier attempts.
    const { data: existing } = await supabase.auth.mfa.listFactors();
    for (const f of existing?.all ?? []) {
      if (f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data, error: enrollError } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: `${t('appName')} ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`,
    });
    setBusy(false);
    if (enrollError || !data) {
      setError(t('startFailed'));
      return;
    }
    setEnrolment({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  }

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    if (!enrolment || code.length !== 6) return;
    setBusy(true);
    setError(null);
    const { error: verifyError } = await createClient().auth.mfa.challengeAndVerify({
      factorId: enrolment.id,
      code,
    });
    setBusy(false);
    if (verifyError) {
      setCode('');
      setError(t('wrongCode'));
      return;
    }
    toast.success(t('done'));
    onDone();
  }

  async function cancel() {
    if (enrolment) await createClient().auth.mfa.unenroll({ factorId: enrolment.id });
    setEnrolment(null);
    setCode('');
    onCancel?.();
  }

  if (!enrolment) {
    return (
      <div className="space-y-2">
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button onClick={() => void start()} disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Smartphone className="size-4" />}
          {t('start')}
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={confirm} className="space-y-4">
      <ol className="space-y-4 text-sm text-foreground">
        <li className="space-y-2">
          <p>
            <span className="font-medium">1.</span> {t('stepScan')}
          </p>
          <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
            {/* eslint-disable-next-line @next/next/no-img-element -- data URI from Supabase */}
            <img
              src={enrolment.qr}
              alt={t('qrAlt')}
              width={168}
              height={168}
              className="rounded-lg border border-border bg-white p-2"
            />
            <div className="min-w-0 space-y-1">
              <p className="text-xs text-muted-foreground">{t('manualKey')}</p>
              <div className="flex items-center gap-1.5">
                <code className="break-all rounded bg-muted px-2 py-1 font-mono text-xs">{enrolment.secret}</code>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t('copyKey')}
                  onClick={() => {
                    void navigator.clipboard.writeText(enrolment.secret).then(
                      () => toast.success(t('copied')),
                      () => undefined,
                    );
                  }}
                >
                  <Copy className="size-3.5" />
                </Button>
              </div>
            </div>
          </div>
        </li>
        <li className="space-y-2">
          <Label htmlFor="two-step-setup-code">
            <span className="font-medium">2.</span> {t('stepCode')}
          </Label>
          <Input
            id="two-step-setup-code"
            value={code}
            onChange={(e) => setCode(cleanCode(e.target.value))}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="123456"
            className="h-11 max-w-[12rem] text-center font-mono text-xl tracking-[0.35em]"
            autoFocus
          />
        </li>
      </ol>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={code.length !== 6 || busy}>
          {busy && <Loader2 className="size-4 animate-spin" />}
          {t('confirm')}
        </Button>
        <Button type="button" variant="ghost" onClick={() => void cancel()} disabled={busy}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  );
}

/** Settings > Login & security: turn two-step on or off, and (admins) require it. */
export function TwoStepCard() {
  const t = useTranslations('TwoStep.card');
  const { account, canManageMembers, refreshProfile } = useAuth();
  const [factors, setFactors] = useState<Factor[] | null>(null);
  const [settingUp, setSettingUp] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [savingRequire, setSavingRequire] = useState(false);
  const [requireOverride, setRequireOverride] = useState<boolean | null>(null);
  const required = requireOverride ?? account?.require_two_step ?? false;

  const reload = useCallback(async () => {
    setFactors(await loadFactors());
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadFactors().then((rows) => {
      if (!cancelled) setFactors(rows);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const on = (factors?.length ?? 0) > 0;

  async function remove(factor: Factor) {
    setRemoving(factor.id);
    const { error } = await createClient().auth.mfa.unenroll({ factorId: factor.id });
    setRemoving(null);
    if (error) {
      toast.error(t('removeFailed'));
      return;
    }
    toast.success(t('removed'));
    void reload();
  }

  async function setRequired(value: boolean) {
    if (!account) return;
    setSavingRequire(true);
    const { error } = await createClient().from('accounts').update({ require_two_step: value }).eq('id', account.id);
    setSavingRequire(false);
    if (error) {
      toast.error(t('requireFailed'));
      return;
    }
    setRequireOverride(value);
    toast.success(value ? t('requireOn') : t('requireOff'));
    void refreshProfile();
  }

  const lastFactorLocked = required && (factors?.length ?? 0) <= 1;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <ShieldCheck className="size-4 text-primary" aria-hidden />
          {t('title')}
          {factors && (
            <Badge variant={on ? 'default' : 'outline'} className="ml-1">
              {on ? t('statusOn') : t('statusOff')}
            </Badge>
          )}
        </CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!factors ? (
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
        ) : (
          <>
            {on && (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {factors.map((f) => (
                  <li key={f.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                    <KeyRound className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-foreground">{f.friendly_name || t('authenticator')}</p>
                      <p className="text-xs text-muted-foreground">
                        {t('addedOn', { date: new Date(f.created_at).toLocaleDateString() })}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive"
                      disabled={removing === f.id || lastFactorLocked}
                      title={lastFactorLocked ? t('requiredHint') : undefined}
                      onClick={() => void remove(f)}
                    >
                      {removing === f.id ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                      {t('remove')}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {settingUp ? (
              <TwoStepSetup
                onDone={() => {
                  setSettingUp(false);
                  void reload();
                }}
                onCancel={() => setSettingUp(false)}
              />
            ) : (
              <Button variant={on ? 'outline' : 'default'} size="sm" onClick={() => setSettingUp(true)}>
                <Smartphone className="size-4" />
                {on ? t('addAnother') : t('turnOn')}
              </Button>
            )}
            <p className="text-xs text-muted-foreground">{t('lostPhone')}</p>
          </>
        )}

        {canManageMembers && account && (
          <div className="flex items-start justify-between gap-4 border-t border-border pt-4">
            <div>
              <Label htmlFor="require-two-step" className="text-sm font-medium text-foreground">
                {t('requireLabel')}
              </Label>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {on || required ? t('requireHint') : t('requireNeedsOwn')}
              </p>
            </div>
            <Switch
              id="require-two-step"
              checked={required}
              disabled={savingRequire || (!on && !required)}
              onCheckedChange={(v) => void setRequired(v)}
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Full-screen step shown when the workspace requires two-step and this person has not set it up. */
export function TwoStepRequiredGate() {
  const t = useTranslations('TwoStep.gate');
  const { signOut } = useAuth();
  return (
    <div className="brand-canvas flex min-h-screen items-center justify-center px-4 py-10">
      <Card className="w-full max-w-lg">
        <CardHeader>
          <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10">
            <ShieldOff className="size-5 text-primary" aria-hidden />
          </div>
          <CardTitle className="text-xl text-foreground">{t('title')}</CardTitle>
          <CardDescription>{t('description')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <TwoStepSetup onDone={() => window.location.reload()} />
          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <LogOut className="size-3.5" aria-hidden />
            {t('signOut')}
          </button>
        </CardContent>
      </Card>
    </div>
  );
}
