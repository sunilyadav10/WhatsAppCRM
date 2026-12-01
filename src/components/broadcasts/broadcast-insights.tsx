'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ChevronDown,
  CornerDownRight,
  Loader2,
  MousePointerClick,
  Pencil,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/hooks/use-auth';
import { createClient } from '@/lib/supabase/client';
import {
  FOLLOW_UP_ORDER,
  buttonTaps,
  estimateCost,
  failureReasons,
  followUpCounts,
  formatMoney,
  normalizeCategory,
  parseRate,
  type CountRow,
  type TemplateCategory,
} from '@/lib/broadcast-report';
import type { Broadcast, BroadcastRecipient } from '@/types';

/** "Follow up" menu: start a new broadcast to people by their result. */
export function FollowUpMenu({
  broadcast,
  recipients,
}: {
  broadcast: Broadcast;
  recipients: BroadcastRecipient[];
}) {
  const t = useTranslations('Broadcasts.insights');
  const tResult = useTranslations('Segments.ops');
  const router = useRouter();
  const counts = useMemo(() => followUpCounts(recipients), [recipients]);
  const disabled = broadcast.status === 'draft' || broadcast.status === 'scheduled' || recipients.length === 0;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        render={<Button variant="outline" size="sm" className="border-border" />}
      >
        <CornerDownRight className="h-3.5 w-3.5" />
        {t('followUp')}
        <ChevronDown className="h-3 w-3" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 border-border bg-popover">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="text-xs text-muted-foreground">{t('followUpHint')}</DropdownMenuLabel>
          {FOLLOW_UP_ORDER.map((op) => {
            const count = counts[op as keyof typeof counts] ?? 0;
            return (
              <DropdownMenuItem
                key={op}
                disabled={count === 0}
                onClick={() => router.push(`/broadcasts/new?followUp=${broadcast.id}&result=${op}`)}
                className="flex items-center justify-between gap-3 text-popover-foreground"
              >
                <span>{tResult(`result_${op}`)}</span>
                <span className="tabular-nums text-xs text-muted-foreground">{count.toLocaleString()}</span>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function BarList({ rows, total, tone }: { rows: CountRow[]; total: number; tone: string }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <ul className="space-y-2">
      {rows.slice(0, 6).map((row) => {
        const pct = total > 0 ? Math.round((row.count / total) * 100) : 0;
        return (
          <li key={row.label} className="space-y-1">
            <div className="flex items-baseline justify-between gap-3 text-xs">
              <span className="min-w-0 truncate text-foreground" title={row.label}>
                {row.label}
              </span>
              <span className="shrink-0 tabular-nums text-muted-foreground">
                {row.count.toLocaleString()} · {pct}%
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-muted">
              <div
                className={`h-1.5 rounded-full ${tone}`}
                style={{ width: `${Math.max(4, Math.round((row.count / max) * 100))}%` }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const COST_COLUMN: Record<TemplateCategory, string> = {
  marketing: 'message_cost_marketing',
  utility: 'message_cost_utility',
  authentication: 'message_cost_authentication',
};

/** Button taps, failure reasons and an estimated cost for one broadcast. */
export function BroadcastInsights({
  broadcast,
  recipients,
}: {
  broadcast: Broadcast;
  recipients: BroadcastRecipient[];
}) {
  const t = useTranslations('Broadcasts.insights');
  const { accountId, canEditSettings, defaultCurrency } = useAuth();
  const taps = useMemo(() => buttonTaps(recipients), [recipients]);
  const failures = useMemo(() => failureReasons(recipients, t('unknownReason')), [recipients, t]);
  const tapped = taps.reduce((n, r) => n + r.count, 0);
  const delivered = useMemo(
    () => recipients.filter((r) => ['delivered', 'read', 'replied'].includes(r.status)).length,
    [recipients],
  );

  const [category, setCategory] = useState<TemplateCategory | null>(null);
  const [rate, setRate] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    const db = createClient();
    void Promise.all([
      db
        .from('message_templates')
        .select('category')
        .eq('name', broadcast.template_name)
        .eq('language', broadcast.template_language ?? 'en_US')
        .limit(1)
        .maybeSingle(),
      db
        .from('accounts')
        .select('message_cost_marketing, message_cost_utility, message_cost_authentication')
        .eq('id', accountId)
        .maybeSingle(),
    ]).then(([tpl, acct]) => {
      if (cancelled) return;
      const cat = normalizeCategory((tpl.data as { category?: string } | null)?.category);
      const row = (acct.data ?? {}) as Record<string, number | string | null>;
      const raw = row[COST_COLUMN[cat]];
      setCategory(cat);
      setRate(raw === null || raw === undefined ? null : Number(raw));
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [accountId, broadcast.template_name, broadcast.template_language]);

  const cost = estimateCost(delivered, rate);

  async function saveRate() {
    if (!accountId || !category) return;
    const parsed = parseRate(draft);
    if (parsed === 'invalid') {
      toast.error(t('rateInvalid'));
      return;
    }
    setSaving(true);
    const { error } = await createClient()
      .from('accounts')
      .update({ [COST_COLUMN[category]]: parsed })
      .eq('id', accountId);
    setSaving(false);
    if (error) {
      toast.error(t('rateSaveFailed'));
      return;
    }
    setRate(parsed);
    setEditing(false);
    toast.success(t('rateSaved'));
  }

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
      <section className="rounded-xl border border-border bg-card p-4">
        <header className="mb-3 flex items-center gap-2">
          <MousePointerClick className="h-4 w-4 text-primary" aria-hidden />
          <h3 className="text-sm font-medium text-foreground">{t('buttonsTitle')}</h3>
          {tapped > 0 && (
            <span className="ml-auto text-xs tabular-nums text-muted-foreground">
              {t('tappedCount', { count: tapped })}
            </span>
          )}
        </header>
        {taps.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t('buttonsEmpty')}</p>
        ) : (
          <BarList rows={taps} total={tapped} tone="bg-primary" />
        )}
      </section>

      <section className="rounded-xl border border-border bg-card p-4">
        <header className="mb-3 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 text-red-400" aria-hidden />
          <h3 className="text-sm font-medium text-foreground">{t('failuresTitle')}</h3>
        </header>
        {failures.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t('failuresEmpty')}</p>
        ) : (
          <BarList rows={failures} total={broadcast.failed_count || failures.reduce((n, r) => n + r.count, 0)} tone="bg-red-500" />
        )}
      </section>

      <section className="rounded-xl border border-border bg-card p-4">
        <header className="mb-3 flex items-center gap-2">
          <Wallet className="h-4 w-4 text-primary" aria-hidden />
          <h3 className="text-sm font-medium text-foreground">{t('costTitle')}</h3>
          {canEditSettings && loaded && !editing && (
            <Button
              variant="ghost"
              size="icon-xs"
              className="ml-auto text-muted-foreground"
              aria-label={t('editRate')}
              onClick={() => {
                setDraft(rate === null ? '' : String(rate));
                setEditing(true);
              }}
            >
              <Pencil />
            </Button>
          )}
        </header>
        {!loaded ? (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        ) : editing ? (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              void saveRate();
            }}
          >
            <label htmlFor="rate-input" className="text-xs text-muted-foreground">
              {t('rateLabel', { category: t(`category.${category ?? 'marketing'}`), currency: defaultCurrency })}
            </label>
            <div className="flex gap-2">
              <Input
                id="rate-input"
                inputMode="decimal"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="0.0000"
                className="h-8"
                autoFocus
              />
              <Button type="submit" size="sm" className="h-8" disabled={saving}>
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {t('save')}
              </Button>
              <Button type="button" variant="ghost" size="sm" className="h-8" onClick={() => setEditing(false)}>
                {t('cancel')}
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">{t('rateHelp')}</p>
          </form>
        ) : cost === null ? (
          <p className="text-xs text-muted-foreground">
            {canEditSettings ? t('costNoRateAdmin') : t('costNoRate')}
          </p>
        ) : (
          <div>
            <p className="text-2xl font-bold tabular-nums text-foreground">
              {formatMoney(cost, defaultCurrency)}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {t('costBreakdown', {
                count: delivered,
                rate: formatMoney(rate ?? 0, defaultCurrency),
                category: t(`category.${category ?? 'marketing'}`),
              })}
            </p>
            {delivered > 0 && broadcast.replied_count > 0 && (
              <p className="mt-2 text-xs text-muted-foreground">
                {t('costPerReply', {
                  amount: formatMoney(Math.round((cost / broadcast.replied_count) * 100) / 100, defaultCurrency),
                })}
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
