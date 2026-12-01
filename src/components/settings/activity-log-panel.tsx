'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Download,
  History,
  KeyRound,
  Loader2,
  Megaphone,
  MessagesSquare,
  Search,
  Settings2,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/hooks/use-auth';
import { createClient } from '@/lib/supabase/client';
import {
  ACTIVITY_CATEGORIES,
  KNOWN_ACTIONS,
  actionKey,
  activityCategory,
  activityCsv,
  activityValues,
  entityTypesFor,
  groupByDay,
  type ActivityCategory,
  type ActivityEntry,
} from '@/lib/activity-log';
import { cn } from '@/lib/utils';

const PAGE = 50;
const SYSTEM = '__system__';

const CATEGORY_ICON: Record<ActivityCategory, LucideIcon> = {
  contacts: Users,
  chats: MessagesSquare,
  broadcasts: Megaphone,
  automation: Bot,
  access: KeyRound,
  settings: Settings2,
};

const RANGES = ['7', '30', '90', 'all'] as const;
type Range = (typeof RANGES)[number];

const selectClass =
  'h-9 rounded-lg border border-border bg-card px-2.5 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary';

export function ActivityLogPanel() {
  const t = useTranslations('Settings.activity');
  const { accountId, canEditSettings } = useAuth();
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [category, setCategory] = useState<ActivityCategory | 'all'>('all');
  const [actor, setActor] = useState<string>('all');
  const [range, setRange] = useState<Range>('30');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [exporting, setExporting] = useState(false);
  const seq = useRef(0);

  // Member and team names for the sentences.
  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    const db = createClient();
    void Promise.all([
      db.from('profiles').select('user_id, full_name, email').eq('account_id', accountId),
      db.from('teams').select('id, name').eq('account_id', accountId),
    ]).then(([profiles, teams]) => {
      if (cancelled) return;
      const map: Record<string, string> = {};
      const list: { id: string; name: string }[] = [];
      for (const p of (profiles.data ?? []) as { user_id: string; full_name: string | null; email: string | null }[]) {
        const name = p.full_name || p.email || '';
        map[p.user_id] = name;
        list.push({ id: p.user_id, name });
      }
      for (const team of (teams.data ?? []) as { id: string; name: string }[]) map[team.id] = team.name;
      setNames(map);
      setPeople(list.sort((a, b) => a.name.localeCompare(b.name)));
    });
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  const buildQuery = useCallback(
    (before: string | null, limit: number) => {
      let query = createClient()
        .from('activity_log')
        .select('*')
        .eq('account_id', accountId ?? '')
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(limit);
      if (category !== 'all') query = query.in('entity_type', entityTypesFor(category));
      if (actor === SYSTEM) query = query.is('actor_id', null);
      else if (actor !== 'all') query = query.eq('actor_id', actor);
      if (range !== 'all') {
        query = query.gte('created_at', new Date(Date.now() - Number(range) * 86_400_000).toISOString());
      }
      const term = search.trim().replace(/[%_,()]/g, ' ').trim();
      if (term) query = query.ilike('entity_label', `%${term}%`);
      if (before) query = query.lt('created_at', before);
      return query;
    },
    [accountId, category, actor, range, search],
  );

  useEffect(() => {
    if (!accountId || !canEditSettings) return;
    const mine = ++seq.current;
    const timer = setTimeout(() => {
      void buildQuery(null, PAGE + 1).then(({ data, error }) => {
        if (mine !== seq.current) return;
        if (error) toast.error(t('loadFailed'));
        const rows = (data ?? []) as ActivityEntry[];
        setHasMore(rows.length > PAGE);
        setEntries(rows.slice(0, PAGE));
        setLoading(false);
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [accountId, canEditSettings, buildQuery, t]);

  async function loadMore() {
    const last = entries[entries.length - 1];
    if (!last) return;
    setLoadingMore(true);
    const { data, error } = await buildQuery(last.created_at, PAGE + 1);
    setLoadingMore(false);
    if (error) {
      toast.error(t('loadFailed'));
      return;
    }
    const rows = (data ?? []) as ActivityEntry[];
    setHasMore(rows.length > PAGE);
    setEntries((prev) => [...prev, ...rows.slice(0, PAGE)]);
  }

  const describe = useCallback(
    (entry: ActivityEntry) => {
      const values = activityValues(entry, names, t('system'));
      const key = actionKey(entry.action);
      return KNOWN_ACTIONS.has(key)
        ? t(`actions.${key}`, values)
        : t('actions.unknown', { ...values, action: entry.action });
    },
    [names, t],
  );

  async function exportCsv() {
    setExporting(true);
    const { data, error } = await buildQuery(null, 5000);
    setExporting(false);
    if (error) {
      toast.error(t('exportFailed'));
      return;
    }
    const rows = ((data ?? []) as ActivityEntry[]).map((e) => ({
      when: new Date(e.created_at).toISOString(),
      who: activityValues(e, names, t('system')).actor as string,
      what: describe(e),
      type: e.action,
    }));
    const blob = new Blob([activityCsv(rows)], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `activity-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const groups = useMemo(() => groupByDay(entries), [entries]);
  const dayFmt = useMemo(() => new Intl.DateTimeFormat(undefined, { dateStyle: 'full' }), []);
  const timeFmt = useMemo(() => new Intl.DateTimeFormat(undefined, { timeStyle: 'short' }), []);

  if (!canEditSettings) {
    return (
      <Card className="p-6 text-sm text-muted-foreground">
        <History className="mb-2 size-5" aria-hidden />
        {t('adminOnly')}
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
              <History className="size-4 text-primary" aria-hidden />
              {t('title')}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{t('description')}</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void exportCsv()} disabled={exporting || entries.length === 0}>
            {exporting ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
            {t('export')}
          </Button>
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setLoading(true);
              }}
              placeholder={t('searchPlaceholder')}
              aria-label={t('searchPlaceholder')}
              className="pl-8"
            />
          </div>
          <select
            aria-label={t('categoryLabel')}
            value={category}
            onChange={(e) => {
              setCategory(e.target.value as ActivityCategory | 'all');
              setLoading(true);
            }}
            className={selectClass}
          >
            <option value="all">{t('allCategories')}</option>
            {ACTIVITY_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`categories.${c}`)}
              </option>
            ))}
          </select>
          <select
            aria-label={t('personLabel')}
            value={actor}
            onChange={(e) => {
              setActor(e.target.value);
              setLoading(true);
            }}
            className={selectClass}
          >
            <option value="all">{t('everyone')}</option>
            <option value={SYSTEM}>{t('system')}</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            aria-label={t('rangeLabel')}
            value={range}
            onChange={(e) => {
              setRange(e.target.value as Range);
              setLoading(true);
            }}
            className={selectClass}
          >
            {RANGES.map((r) => (
              <option key={r} value={r}>
                {r === 'all' ? t('rangeAll') : t('rangeDays', { days: Number(r) })}
              </option>
            ))}
          </select>
        </div>
      </Card>

      <Card className="p-0">
        {loading ? (
          <div className="flex h-40 items-center justify-center">
            <Loader2 className="size-5 animate-spin text-primary" />
          </div>
        ) : entries.length === 0 ? (
          <div className="flex h-40 flex-col items-center justify-center gap-1 px-6 text-center">
            <History className="size-5 text-muted-foreground" aria-hidden />
            <p className="text-sm text-muted-foreground">{t('empty')}</p>
          </div>
        ) : (
          <div>
            {groups.map((group) => (
              <section key={group.day}>
                <h3 className="sticky top-0 border-b border-border bg-card/95 px-5 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground backdrop-blur">
                  {dayFmt.format(new Date(`${group.day}T12:00:00`))}
                </h3>
                <ul className="divide-y divide-border">
                  {group.entries.map((entry) => {
                    const cat = activityCategory(entry);
                    const Icon = CATEGORY_ICON[cat];
                    const danger = entry.action === 'contact.erased' || entry.action.endsWith('.deleted') || entry.action === 'api_key.revoked';
                    return (
                      <li key={entry.id} className="flex items-start gap-3 px-5 py-3">
                        <span
                          className={cn(
                            'mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg',
                            danger ? 'bg-red-500/10 text-red-400' : 'bg-primary-soft text-primary',
                          )}
                        >
                          <Icon className="size-3.5" aria-hidden />
                        </span>
                        <p className="min-w-0 flex-1 text-sm text-foreground">{describe(entry)}</p>
                        <time
                          dateTime={entry.created_at}
                          className="shrink-0 text-xs tabular-nums text-muted-foreground"
                          title={new Date(entry.created_at).toLocaleString()}
                        >
                          {timeFmt.format(new Date(entry.created_at))}
                        </time>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
            {hasMore && (
              <div className="border-t border-border p-3 text-center">
                <Button variant="ghost" size="sm" onClick={() => void loadMore()} disabled={loadingMore}>
                  {loadingMore && <Loader2 className="size-3.5 animate-spin" />}
                  {t('loadMore')}
                </Button>
              </div>
            )}
          </div>
        )}
      </Card>
      <p className="text-xs text-muted-foreground">{t('retention')}</p>
    </div>
  );
}
