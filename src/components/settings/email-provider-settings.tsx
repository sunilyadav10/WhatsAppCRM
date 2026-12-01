'use client';

// ============================================================
// Settings > Email
//
// One status card that answers "will our emails arrive?", plus the
// form to connect the account's own provider (Microsoft 365 through an
// Azure app, or Resend). Without one, the deployment's default sender
// is used and the card says so. Secrets are write-only: the API only
// ever returns a masked hint of what is saved.
// ============================================================

import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Building2,
  CircleDashed,
  Clock,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  MailCheck,
  PlugZap,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { SettingsPanelHead } from '@/components/settings/settings-panel-head';
import { cn } from '@/lib/utils';
import { useAuth } from '@/hooks/use-auth';
import { hasMinRole } from '@/lib/auth/roles';

type Kind = 'ms365' | 'resend';

interface OwnConfig {
  provider: Kind;
  providerLabel: string;
  fromEmail: string;
  fromName: string | null;
  replyTo: string | null;
  enabled: boolean;
  lastCheckAt: string | null;
  lastCheckStatus: 'working' | 'broken' | null;
  lastCheckError: string | null;
  credentials: Record<string, string | null>;
}

interface Fallback {
  provider: Kind;
  providerLabel: string;
  fromEmail: string;
  fromName: string | null;
  replyTo: string | null;
  lastCheckAt: string | null;
  lastCheckStatus: 'working' | 'broken' | null;
  lastCheckError: string | null;
  credentials: Record<string, string | null>;
}

interface Settings {
  own: OwnConfig | null;
  fallback: Fallback | null;
  active: 'own' | 'fallback' | null;
}

interface TestResult {
  status: 'working' | 'broken';
  to: string;
  checkedAt: string;
  error: string | null;
  source: 'own' | 'fallback';
}

type Health = 'working' | 'broken' | 'unchecked' | 'fallback' | 'not_configured';

const PROVIDERS: { kind: Kind; icon: typeof Mail }[] = [
  { kind: 'ms365', icon: Building2 },
  { kind: 'resend', icon: Send },
];

const SECRET_FIELDS: Record<Kind, { key: string; secret: boolean }[]> = {
  ms365: [
    { key: 'tenantId', secret: false },
    { key: 'clientId', secret: false },
    { key: 'clientSecret', secret: true },
  ],
  resend: [{ key: 'apiKey', secret: true }],
};

/** The non-secret credential values (IDs) the API shows in full. */
function visibleIds(kind: Kind, creds: Record<string, string | null>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const { key, secret } of SECRET_FIELDS[kind]) {
    const v = creds[key];
    if (!secret && v) out[key] = v;
  }
  return out;
}

export function EmailProviderSettings() {
  const t = useTranslations('Settings.email');
  const locale = useLocale();
  const { accountRole } = useAuth();
  // Email settings are admin-only; skip the request (and its 403) for
  // anyone else once the role is known.
  const isAdmin = accountRole ? hasMinRole(accountRole, 'admin') : null;

  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [test, setTest] = useState<TestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);

  const [kind, setKind] = useState<Kind>('ms365');
  const [fromEmail, setFromEmail] = useState('');
  const [fromName, setFromName] = useState('');
  const [replyTo, setReplyTo] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [secrets, setSecrets] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/settings/email-provider', { cache: 'no-store' });
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      if (!res.ok) throw new Error();
      const data = (await res.json()) as Settings;
      setSettings(data);
      // Fill the form with what is in use now, so the current setup is
      // visible and editable. Secrets are never sent to the browser: only
      // the IDs are filled in, the secret field shows its masked hint.
      const source = data.own ?? data.fallback;
      if (source) {
        setKind(source.provider);
        setFromEmail(source.fromEmail);
        setFromName(source.fromName ?? '');
        setReplyTo(source.replyTo ?? '');
        setSecrets(visibleIds(source.provider, source.credentials));
      } else {
        setSecrets({});
      }
      if (data.own) setEnabled(data.own.enabled);
    } catch {
      toast.error(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (isAdmin) void load();
  }, [load, isAdmin]);

  const own = settings?.own ?? null;
  const fallback = settings?.fallback ?? null;

  const health: Health = useMemo(() => {
    if (!settings?.active) return 'not_configured';
    const activeCfg = settings.active === 'own' ? own : fallback;
    const latest =
      test && test.source === settings.active ? test.status : activeCfg?.lastCheckStatus ?? null;
    if (latest) return latest;
    return settings.active === 'fallback' ? 'fallback' : 'unchecked';
  }, [settings, test, own, fallback]);

  const activeCfg = settings?.active === 'own' ? own : settings?.active === 'fallback' ? fallback : null;
  const freshTest = test && test.source === settings?.active ? test : null;
  const lastCheckedAt = freshTest?.checkedAt ?? activeCfg?.lastCheckAt ?? null;
  const lastError = freshTest
    ? freshTest.status === 'broken'
      ? freshTest.error
      : null
    : activeCfg?.lastCheckStatus === 'broken'
      ? activeCfg.lastCheckError
      : null;

  const tone =
    health === 'working'
      ? 'wa-tone-ok'
      : health === 'broken'
        ? 'wa-tone-bad'
        : health === 'not_configured'
          ? 'wa-tone-warn'
          : 'wa-tone-neutral';
  const Icon =
    health === 'working'
      ? ShieldCheck
      : health === 'broken'
        ? ShieldAlert
        : health === 'not_configured'
          ? PlugZap
          : health === 'fallback'
            ? MailCheck
            : CircleDashed;

  const activeSender =
    settings?.active === 'own' && own
      ? { label: own.providerLabel, email: own.fromEmail }
      : settings?.active === 'fallback' && fallback
        ? { label: fallback.providerLabel, email: fallback.fromEmail }
        : null;

  async function sendTest() {
    setTesting(true);
    try {
      const res = await fetch('/api/settings/email-provider/test', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok && !data.status) {
        toast.error(data.error || t('testFailed'));
        return;
      }
      if (data.status === 'not_configured') {
        toast.error(t('state_not_configured'));
        return;
      }
      setTest(data as TestResult);
      if (data.status === 'working') toast.success(t('testSent', { email: data.to }));
      else toast.error(t('testBroken'), { duration: 8000 });
    } catch {
      toast.error(t('networkError'));
    } finally {
      setTesting(false);
    }
  }

  async function save() {
    setSaving(true);
    try {
      const res = await fetch('/api/settings/email-provider', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: kind,
          fromEmail,
          fromName,
          replyTo,
          enabled,
          credentials: secrets,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || t('saveFailed'));
        return;
      }
      toast.success(data.needsTest ? t('savedTestNow') : t('saved'));
      setTest(null);
      await load();
    } catch {
      toast.error(t('networkError'));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    setRemoving(true);
    try {
      const res = await fetch('/api/settings/email-provider', { method: 'DELETE' });
      if (!res.ok) {
        toast.error(t('removeFailed'));
        return;
      }
      toast.success(t('removed'));
      setTest(null);
      await load();
    } catch {
      toast.error(t('networkError'));
    } finally {
      setRemoving(false);
    }
  }

  const ago = (iso: string | null) => {
    if (!iso) return t('never');
    const diff = Math.round((Date.parse(iso) - Date.now()) / 1000);
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    const abs = Math.abs(diff);
    if (abs < 45) return t('justNow');
    if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
    if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
    return rtf.format(Math.round(diff / 86400), 'day');
  };

  if (loading && isAdmin !== false) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> {t('loading')}
      </div>
    );
  }

  if (forbidden || isAdmin === false) {
    return (
      <>
        <SettingsPanelHead title={t('title')} description={t('desc')} />
        <p className="text-sm text-muted-foreground">{t('adminOnly')}</p>
      </>
    );
  }

  const sameProviderSaved = own?.provider === kind;
  const fallbackSameKind = !own && fallback?.provider === kind;
  // A secret is needed unless one is already saved for this provider.
  const missing = SECRET_FIELDS[kind]
    .filter(({ key, secret }) => {
      if ((secrets[key] ?? '').trim()) return false;
      return !(secret && sameProviderSaved && own?.credentials[key]);
    })
    .map(({ key }) => t(`field_${key}`));
  if (!fromEmail.trim()) missing.unshift(t('fromEmail'));
  const details = activeCfg
    ? [
        { label: t('detail_provider'), value: activeCfg.providerLabel },
        { label: t('fromEmail'), value: activeCfg.fromEmail },
        { label: t('fromName'), value: activeCfg.fromName },
        { label: t('replyTo'), value: activeCfg.replyTo },
        ...SECRET_FIELDS[activeCfg.provider].map(({ key, secret }) => ({
          label: t(`field_${key}`),
          value: activeCfg.credentials[key],
          secret,
          mono: true,
        })),
      ]
    : [];

  return (
    <>
      <SettingsPanelHead title={t('title')} description={t('desc')} />

      <section
        aria-live="polite"
        aria-label={t('statusLabel')}
        className={`${tone} rounded-xl border border-[var(--tone-border)] bg-[var(--tone-bg)] p-4 sm:p-5`}
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--tone-chip)] text-[var(--tone-icon)]">
              <Icon className="size-5" aria-hidden />
            </span>
            <div className="min-w-0 space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--tone-fg)]/80">
                {t('statusLabel')}
              </p>
              <h3 className="text-base font-semibold leading-tight text-[var(--tone-fg)]">
                {t(`state_${health}`)}
              </h3>
              <p className="text-sm text-[var(--tone-fg)]/85">
                {activeSender
                  ? t(`desc_${health}`, { provider: activeSender.label, email: activeSender.email })
                  : t('desc_not_configured')}
              </p>
            </div>
          </div>
          {settings?.active && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void sendTest()}
              disabled={testing}
              className="shrink-0 bg-background/70"
            >
              {testing ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              {testing ? t('sending') : t('sendTest')}
            </Button>
          )}
        </div>

        {settings?.active && (
          <dl className="mt-4 grid gap-2 text-xs sm:grid-cols-2">
            <div className="flex items-center gap-2 rounded-lg bg-background/60 px-3 py-2">
              <Mail className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <dt className="text-muted-foreground">{t('sender')}</dt>
              <dd className="ml-auto truncate font-medium text-foreground">{activeSender?.email}</dd>
            </div>
            <div className="flex items-center gap-2 rounded-lg bg-background/60 px-3 py-2">
              <Clock className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <dt className="text-muted-foreground">{t('lastTested')}</dt>
              <dd className="ml-auto font-medium text-foreground">{ago(lastCheckedAt)}</dd>
            </div>
          </dl>
        )}

        {activeCfg && (
          <div className="mt-3 rounded-lg bg-background/60 px-3 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-foreground">{t('detailsTitle')}</p>
              <p className="text-[11px] text-muted-foreground">
                {settings?.active === 'own' ? t('detailsSourceOwn') : t('detailsSourceEnv')}
              </p>
            </div>
            <dl className="mt-2 grid gap-x-6 gap-y-1.5 text-xs sm:grid-cols-2">
              {details.map((d) => (
                <div key={d.label} className="flex min-w-0 items-baseline gap-2">
                  <dt className="shrink-0 text-muted-foreground">{d.label}</dt>
                  <dd
                    className={cn(
                      'ml-auto flex min-w-0 items-center gap-1 truncate text-right font-medium text-foreground',
                      'mono' in d && d.mono && 'font-mono text-[11px]',
                    )}
                    title={'secret' in d && d.secret ? t('secretHidden') : d.value ?? undefined}
                  >
                    {'secret' in d && d.secret && d.value && <Lock className="size-3 shrink-0 text-muted-foreground" aria-hidden />}
                    <span className="truncate">{d.value || <span className="font-sans font-normal text-muted-foreground">{t('notSet')}</span>}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        )}

        {health === 'broken' && lastError && (
          <p className="mt-3 flex gap-2 rounded-lg bg-background/70 px-3 py-2 text-xs text-foreground">
            <XCircle className="mt-0.5 size-3.5 shrink-0 text-[var(--wa-bad)]" aria-hidden />
            <span>{lastError}</span>
          </p>
        )}
      </section>

      <div className="mt-6 space-y-5 rounded-xl border border-border bg-card p-4 sm:p-5">
        <div>
          <h3 className="text-sm font-semibold text-foreground">{own ? t('ownTitleSaved') : t('ownTitle')}</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {fallback && !own ? t('ownDescPrefilled', { provider: fallback.providerLabel }) : t('ownDesc')}
          </p>
        </div>

        <div role="radiogroup" aria-label={t('providerLabel')} className="grid gap-3 sm:grid-cols-2">
          {PROVIDERS.map(({ kind: k, icon: PIcon }) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setKind(k)}
              className={cn(
                'flex items-start gap-3 rounded-lg border p-3 text-left transition-colors',
                kind === k ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border hover:bg-muted',
              )}
            >
              <PIcon className={cn('mt-0.5 size-5 shrink-0', kind === k ? 'text-primary' : 'text-muted-foreground')} aria-hidden />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">{t(`provider_${k}`)}</span>
                <span className="block text-xs text-muted-foreground">{t(`provider_${k}_hint`)}</span>
              </span>
            </button>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="email-from">{t('fromEmail')}</Label>
            <Input
              id="email-from"
              type="email"
              value={fromEmail}
              onChange={(e) => setFromEmail(e.target.value)}
              placeholder={t('fromEmailPlaceholder')}
              className="bg-muted"
            />
            <p className="text-xs text-muted-foreground">{t(`fromEmailHint_${kind}`)}</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="email-name">{t('fromName')}</Label>
            <Input
              id="email-name"
              value={fromName}
              maxLength={80}
              onChange={(e) => setFromName(e.target.value)}
              placeholder={t('fromNamePlaceholder')}
              className="bg-muted"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="email-reply">
              {t('replyTo')} <span className="text-xs text-muted-foreground">{t('optional')}</span>
            </Label>
            <Input
              id="email-reply"
              type="email"
              value={replyTo}
              onChange={(e) => setReplyTo(e.target.value)}
              placeholder={t('replyToPlaceholder')}
              className="bg-muted"
            />
          </div>
        </div>

        <div className="space-y-4 rounded-lg border border-dashed border-border p-3 sm:p-4">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <KeyRound className="size-3.5" aria-hidden /> {t('credentials')}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            {SECRET_FIELDS[kind].map(({ key, secret }) => {
              const saved = secret && sameProviderSaved ? own?.credentials[key] : null;
              const fromDefault = secret && fallbackSameKind ? fallback?.credentials[key] : null;
              return (
                <div key={key} className={cn('space-y-2', key === 'apiKey' || key === 'clientSecret' ? 'sm:col-span-2' : '')}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label htmlFor={`email-${key}`}>{t(`field_${key}`)}</Label>
                    {(saved || fromDefault) && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                        <Lock className="size-3" aria-hidden />
                        {saved ? t('secretSaved', { value: saved }) : t('secretDefault', { value: fromDefault ?? '' })}
                      </span>
                    )}
                  </div>
                  <Input
                    id={`email-${key}`}
                    type={secret ? 'password' : 'text'}
                    autoComplete="off"
                    spellCheck={false}
                    value={secrets[key] ?? ''}
                    onChange={(e) => setSecrets((s) => ({ ...s, [key]: e.target.value }))}
                    placeholder={
                      saved ? t('secretKeepPlaceholder') : fromDefault ? t('secretOwnPlaceholder') : t(`field_${key}_placeholder`)
                    }
                    className="bg-muted font-mono text-xs"
                  />
                </div>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">{t(`credentialsHint_${kind}`)}</p>
        </div>

        {own && (
          <div className="flex items-center justify-between gap-3 rounded-lg bg-muted/60 px-3 py-2">
            <div>
              <p className="text-sm font-medium text-foreground">{t('useOwn')}</p>
              <p className="text-xs text-muted-foreground">{t('useOwnHint')}</p>
            </div>
            <Switch checked={enabled} onCheckedChange={(v: boolean) => setEnabled(v)} aria-label={t('useOwn')} />
          </div>
        )}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          {own ? (
            <Button
              variant="ghost"
              onClick={() => void remove()}
              disabled={removing}
              className="text-muted-foreground hover:text-destructive"
            >
              {removing ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
              {fallback ? t('removeUseDefault') : t('remove')}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex flex-col items-stretch gap-1.5 sm:items-end">
            <Button onClick={() => void save()} disabled={saving || missing.length > 0}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
              {saving ? t('saving') : own ? t('saveChanges') : t('connect')}
            </Button>
            {missing.length > 0 && (
              <p className="text-xs text-muted-foreground" aria-live="polite">
                {t('missingToSave', { fields: missing.join(', ') })}
              </p>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
