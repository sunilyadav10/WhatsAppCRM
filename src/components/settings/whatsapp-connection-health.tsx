'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  CheckCircle2,
  CircleDashed,
  Clock,
  Inbox,
  Loader2,
  PlugZap,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import type { WhatsAppConfig } from '@/types';

/**
 * One card that answers "is WhatsApp working right now?".
 *
 * The state comes from the last stored connection check (migration 061)
 * and the last inbound message the webhook received, so it is accurate
 * on page load without asking Meta. "Validate now" re-runs the check
 * against Meta and stores the result; the card also re-validates on its
 * own when the stored result is older than STALE_MS while the page is
 * open, and polls the row so a new inbound message shows up live.
 */

type Health = 'not_configured' | 'unchecked' | 'checking' | 'working' | 'broken';

type Check = { status: 'working' | 'broken' | null; at: string | null; checks: Record<string, boolean | null>; errors: string[] };

type Props = {
  config: WhatsAppConfig | null;
  accountId: string | null;
  /** Result of the credentials probe run when the page loaded. */
  credentialsOk: boolean | null;
  credentialsMessage?: string;
};

const STALE_MS = 10 * 60_000;
const POLL_MS = 60_000;

// Checks shown to people, in reading order. The local registration flag
// only matters when Meta did not report its own status.
const CHECK_ORDER = [
  'token_decryptable',
  'phone_metadata_ok',
  'meta_cloud_api_connected',
  'locally_marked_registered',
  'waba_subscribed_to_app',
] as const;

function fromConfig(config: WhatsAppConfig | null): Check {
  return {
    status: config?.last_check_status ?? null,
    at: config?.last_check_at ?? null,
    checks: config?.last_check_detail?.checks ?? {},
    errors: config?.last_check_detail?.errors ?? [],
  };
}

export function WhatsAppConnectionHealth({ config, accountId, credentialsOk, credentialsMessage }: Props) {
  const t = useTranslations('Settings.whatsapp.health');
  const locale = useLocale();
  const supabase = useMemo(() => createClient(), []);

  const [check, setCheck] = useState<Check>(() => fromConfig(config));
  const [lastInbound, setLastInbound] = useState<string | null>(config?.last_inbound_at ?? null);
  const [validating, setValidating] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const validatingRef = useRef(false);

  // Re-seed when the parent reloads the row (e.g. after a save).
  useEffect(() => {
    setCheck(fromConfig(config));
    setLastInbound(config?.last_inbound_at ?? null);
  }, [config]);

  const validate = useCallback(
    async (opts: { silent?: boolean } = {}) => {
      if (validatingRef.current) return;
      validatingRef.current = true;
      setValidating(true);
      try {
        const res = await fetch('/api/whatsapp/config/verify-registration');
        const data = await res.json();
        const next: Check = {
          status: data.status ?? (data.live ? 'working' : 'broken'),
          at: data.checked_at ?? new Date().toISOString(),
          checks: data.checks ?? {},
          errors: data.errors ?? (data.message ? [data.message] : []),
        };
        setCheck(next);
        if (data.last_inbound_at) setLastInbound(data.last_inbound_at);
        if (!opts.silent) {
          if (next.status === 'working') toast.success(t('toastWorking'));
          else toast.error(t('toastBroken'), { duration: 8000 });
        }
      } catch {
        if (!opts.silent) toast.error(t('toastUnreachable'));
      } finally {
        validatingRef.current = false;
        setValidating(false);
      }
    },
    [t],
  );

  // Auto-validate when the stored result is missing or stale, and keep
  // doing so while the page stays open and visible.
  useEffect(() => {
    if (!config) return;
    const isStale = () => {
      const at = check.at ? Date.parse(check.at) : 0;
      return Date.now() - at > STALE_MS;
    };
    if (isStale()) void validate({ silent: true });
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible' && isStale()) void validate({ silent: true });
    }, POLL_MS);
    return () => window.clearInterval(id);
    // Only the presence of a config and the last check time matter here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config?.id, check.at, validate]);

  // Poll the stored row so a fresh inbound message (or a check run by a
  // teammate) shows up without a reload.
  useEffect(() => {
    if (!config || !accountId) return;
    const id = window.setInterval(async () => {
      setNow(Date.now());
      if (document.visibilityState !== 'visible') return;
      const { data } = await supabase
        .from('whatsapp_config')
        .select('last_inbound_at, last_check_at, last_check_status, last_check_detail')
        .eq('account_id', accountId)
        .eq('is_primary', true)
        .maybeSingle();
      if (!data) return;
      setLastInbound(data.last_inbound_at ?? null);
      setCheck((prev) =>
        data.last_check_at && (!prev.at || Date.parse(data.last_check_at) > Date.parse(prev.at))
          ? fromConfig(data as WhatsAppConfig)
          : prev,
      );
    }, 30_000);
    return () => window.clearInterval(id);
  }, [config, accountId, supabase]);

  const rtf = useMemo(() => new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }), [locale]);
  const ago = useCallback(
    (iso: string | null) => {
      if (!iso) return null;
      const diff = Math.round((Date.parse(iso) - now) / 1000);
      const abs = Math.abs(diff);
      if (abs < 45) return t('justNow');
      if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
      if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
      return rtf.format(Math.round(diff / 86400), 'day');
    },
    [now, rtf, t],
  );

  const health: Health = !config
    ? 'not_configured'
    : credentialsOk === false
      ? 'broken'
      : check.status
        ? check.status
        : validating
          ? 'checking'
          : 'unchecked';

  const tone =
    health === 'working' ? 'wa-tone-ok' : health === 'broken' ? 'wa-tone-bad' : health === 'not_configured' ? 'wa-tone-warn' : 'wa-tone-neutral';

  const Icon =
    health === 'working'
      ? ShieldCheck
      : health === 'broken'
        ? ShieldAlert
        : health === 'not_configured'
          ? PlugZap
          : health === 'checking'
            ? Loader2
            : CircleDashed;

  const errors = credentialsOk === false && credentialsMessage ? [credentialsMessage, ...check.errors] : check.errors;
  const visibleChecks = CHECK_ORDER.filter((k) => {
    const v = check.checks[k];
    if (v === undefined) return false;
    if (k === 'token_decryptable') return v === false;
    if (k === 'locally_marked_registered') return check.checks.meta_cloud_api_connected == null;
    return true;
  });

  return (
    <section
      aria-live="polite"
      aria-label={t('ariaLabel')}
      className={`${tone} rounded-xl border border-[var(--tone-border)] bg-[var(--tone-bg)] p-4 sm:p-5`}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--tone-chip)] text-[var(--tone-icon)]">
            <Icon className={'size-5' + (health === 'checking' ? ' animate-spin' : '')} aria-hidden />
          </span>
          <div className="min-w-0 space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--tone-fg)]/80">
              {t('label')}
            </p>
            <h3 className="text-base font-semibold leading-tight text-[var(--tone-fg)]">{t(`state_${health}`)}</h3>
            <p className="text-sm text-[var(--tone-fg)]/85">{t(`desc_${health}`)}</p>
          </div>
        </div>
        {config && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => void validate()}
            disabled={validating}
            className="shrink-0 bg-background/70"
          >
            {validating ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
            {validating ? t('validating') : t('validateNow')}
          </Button>
        )}
      </div>

      {config && (
        <dl className="mt-4 grid gap-2 sm:grid-cols-2 text-xs">
          <div className="flex items-center gap-2 rounded-lg bg-background/60 px-3 py-2">
            <Clock className="size-3.5 text-muted-foreground shrink-0" aria-hidden />
            <dt className="text-muted-foreground">{t('lastChecked')}</dt>
            <dd className="ml-auto font-medium text-foreground" title={check.at ? new Date(check.at).toLocaleString(locale) : undefined}>
              {ago(check.at) ?? t('never')}
            </dd>
          </div>
          <div className="flex items-center gap-2 rounded-lg bg-background/60 px-3 py-2">
            <Inbox className="size-3.5 text-muted-foreground shrink-0" aria-hidden />
            <dt className="text-muted-foreground">{t('lastInbound')}</dt>
            <dd className="ml-auto font-medium text-foreground" title={lastInbound ? new Date(lastInbound).toLocaleString(locale) : undefined}>
              {ago(lastInbound) ?? t('noneYet')}
            </dd>
          </div>
        </dl>
      )}

      {visibleChecks.length > 0 && (
        <ul className="mt-3 grid gap-1.5 sm:grid-cols-2" aria-label={t('checksLabel')}>
          {visibleChecks.map((k) => {
            const v = check.checks[k];
            return (
              <li key={k} className="flex items-center gap-2 text-xs text-foreground">
                {v === true ? (
                  <CheckCircle2 className="size-4 shrink-0 text-[var(--wa-ok)]" aria-label={t('passed')} />
                ) : v === false ? (
                  <XCircle className="size-4 shrink-0 text-[var(--wa-bad)]" aria-label={t('failed')} />
                ) : (
                  <CircleDashed className="size-4 shrink-0 text-muted-foreground" aria-label={t('notChecked')} />
                )}
                <span>{t(`check_${k}`)}</span>
              </li>
            );
          })}
        </ul>
      )}

      {health === 'broken' && errors.length > 0 && (
        <ul className="mt-3 space-y-1 rounded-lg bg-background/70 px-3 py-2 text-xs text-foreground">
          {errors.map((e, i) => (
            <li key={i} className="flex gap-2">
              <XCircle className="size-3.5 mt-0.5 shrink-0 text-[var(--wa-bad)]" aria-hidden />
              <span>{e}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
