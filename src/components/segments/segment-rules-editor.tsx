'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Plus, Trash2, Users } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';
import { countryOptions } from '@/lib/contacts/country';
import {
  SEGMENT_FIELDS,
  SEGMENT_FIELD_ORDER,
  changeField,
  changeOperator,
  cleanRules,
  countSegmentContacts,
  isConditionComplete,
  newCondition,
  valueKind,
  type SegmentCondition,
  type SegmentField,
  type SegmentOperator,
  type SegmentRules,
} from '@/lib/segments';
import { cn } from '@/lib/utils';
import type { CustomField, Tag } from '@/types';

export interface SegmentOptions {
  tags: Tag[];
  customFields: CustomField[];
  broadcasts: { id: string; name: string; created_at: string }[];
  loaded: boolean;
}

/** Tags, custom fields and past broadcasts the rule pickers offer. */
export function useSegmentOptions(): SegmentOptions {
  const [state, setState] = useState<SegmentOptions>({
    tags: [],
    customFields: [],
    broadcasts: [],
    loaded: false,
  });
  useEffect(() => {
    let cancelled = false;
    const db = createClient();
    void Promise.all([
      db.from('tags').select('*').order('name'),
      db.from('custom_fields').select('*').order('field_name'),
      db
        .from('broadcasts')
        .select('id, name, created_at')
        .in('status', ['sending', 'sent'])
        .order('created_at', { ascending: false })
        .limit(100),
    ]).then(([tags, fields, broadcasts]) => {
      if (cancelled) return;
      setState({
        tags: (tags.data ?? []) as Tag[],
        customFields: (fields.data ?? []) as CustomField[],
        broadcasts: (broadcasts.data ?? []) as SegmentOptions['broadcasts'],
        loaded: true,
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return state;
}

/** Live count of contacts that match the rules, debounced. */
export function useSegmentCount(rules: SegmentRules, enabled = true) {
  const key = JSON.stringify(cleanRules(rules));
  const [result, setResult] = useState<{ key: string; count: number | null }>({
    key: '',
    count: null,
  });
  const seq = useRef(0);
  useEffect(() => {
    if (!enabled) return;
    const mine = ++seq.current;
    const timer = setTimeout(() => {
      countSegmentContacts(createClient(), JSON.parse(key) as SegmentRules)
        .then((count) => {
          if (mine === seq.current) setResult({ key, count });
        })
        .catch(() => {
          if (mine === seq.current) setResult({ key, count: null });
        });
    }, 350);
    return () => clearTimeout(timer);
  }, [key, enabled]);
  return { count: result.key === key ? result.count : null, loading: enabled && result.key !== key };
}

const selectClass =
  'h-9 min-w-0 rounded-lg border border-border bg-muted px-2.5 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary';

interface EditorProps {
  rules: SegmentRules;
  onChange: (rules: SegmentRules) => void;
  options: SegmentOptions;
  /** Show the live matching count under the rules. */
  showCount?: boolean;
  className?: string;
}

export function SegmentRulesEditor({ rules, onChange, options, showCount = true, className }: EditorProps) {
  const t = useTranslations('Segments');
  const locale = useLocale();
  const countries = useMemo(() => countryOptions(locale), [locale]);
  const { count, loading } = useSegmentCount(rules, showCount);
  const complete = cleanRules(rules).conditions.length;

  function update(index: number, next: SegmentCondition) {
    onChange({ ...rules, conditions: rules.conditions.map((c, i) => (i === index ? next : c)) });
  }
  function remove(index: number) {
    onChange({ ...rules, conditions: rules.conditions.filter((_, i) => i !== index) });
  }
  function add() {
    onChange({ ...rules, conditions: [...rules.conditions, newCondition('tag')] });
  }

  return (
    <div className={cn('space-y-3', className)}>
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <span>{t('matchPrefix')}</span>
        <select
          aria-label={t('matchLabel')}
          value={rules.match}
          onChange={(e) => onChange({ ...rules, match: e.target.value === 'any' ? 'any' : 'all' })}
          className={cn(selectClass, 'h-8 w-auto')}
        >
          <option value="all">{t('matchAll')}</option>
          <option value="any">{t('matchAny')}</option>
        </select>
        <span>{t('matchSuffix')}</span>
      </div>

      {rules.conditions.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
          {t('noRules')}
        </p>
      ) : (
        <ul className="space-y-2">
          {rules.conditions.map((cond, index) => (
            <li key={index}>
              <ConditionRow
                cond={cond}
                options={options}
                countries={countries}
                onChange={(next) => update(index, next)}
                onRemove={() => remove(index)}
                joiner={index > 0 ? (rules.match === 'any' ? t('or') : t('and')) : null}
              />
            </li>
          ))}
        </ul>
      )}

      <Button type="button" variant="outline" size="sm" onClick={add} className="border-border">
        <Plus className="size-4" />
        {t('addRule')}
      </Button>

      {showCount && (
        <div className="flex items-center gap-2 rounded-lg bg-muted/60 px-3 py-2 text-sm" aria-live="polite">
          {loading ? (
            <Loader2 className="size-4 animate-spin text-primary" />
          ) : (
            <Users className="size-4 text-primary" />
          )}
          <span className="text-foreground">
            {count === null
              ? t('countUnknown')
              : complete === 0
                ? t('countAll', { count })
                : t('countMatching', { count })}
          </span>
        </div>
      )}
    </div>
  );
}

function ConditionRow({
  cond,
  options,
  countries,
  onChange,
  onRemove,
  joiner,
}: {
  cond: SegmentCondition;
  options: SegmentOptions;
  countries: { code: string; name: string }[];
  onChange: (cond: SegmentCondition) => void;
  onRemove: () => void;
  joiner: string | null;
}) {
  const t = useTranslations('Segments');
  const kind = valueKind(cond);
  const incomplete = !isConditionComplete(cond);
  const dateFmt = useMemo(
    () => new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }),
    [],
  );

  return (
    <div
      className={cn(
        'flex flex-col gap-2 rounded-lg border bg-card/60 p-2 sm:flex-row sm:items-center',
        incomplete ? 'border-amber-500/40' : 'border-border',
      )}
    >
      {joiner && (
        <span className="w-10 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          {joiner}
        </span>
      )}
      <select
        aria-label={t('fieldLabel')}
        value={cond.field}
        onChange={(e) => onChange(changeField(cond, e.target.value as SegmentField))}
        className={cn(selectClass, 'sm:w-44')}
      >
        {SEGMENT_FIELD_ORDER.map((f) => (
          <option key={f} value={f}>
            {t(`fields.${f}`)}
          </option>
        ))}
      </select>

      {cond.field === 'custom_field' && (
        <select
          aria-label={t('customFieldLabel')}
          value={cond.field_id ?? ''}
          onChange={(e) => onChange({ ...cond, field_id: e.target.value || undefined })}
          className={cn(selectClass, 'sm:w-40')}
        >
          <option value="">{t('pickField')}</option>
          {options.customFields.map((f) => (
            <option key={f.id} value={f.id}>
              {f.field_name}
            </option>
          ))}
        </select>
      )}

      {cond.field === 'broadcast' && (
        <select
          aria-label={t('broadcastLabel')}
          value={cond.broadcast_id ?? ''}
          onChange={(e) => onChange({ ...cond, broadcast_id: e.target.value || undefined })}
          className={cn(selectClass, 'sm:w-48')}
        >
          <option value="">{options.broadcasts.length ? t('pickBroadcast') : t('noBroadcasts')}</option>
          {options.broadcasts.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name} · {dateFmt.format(new Date(b.created_at))}
            </option>
          ))}
        </select>
      )}

      <select
        aria-label={t('operatorLabel')}
        value={cond.op}
        onChange={(e) => onChange(changeOperator(cond, e.target.value as SegmentOperator))}
        className={cn(selectClass, 'sm:w-44')}
      >
        {SEGMENT_FIELDS[cond.field].ops.map((op) => (
          <option key={op} value={op}>
            {t(`ops.${cond.field === 'broadcast' ? `result_${op}` : op}`)}
          </option>
        ))}
      </select>

      {kind === 'tag' && (
        <select
          aria-label={t('valueLabel')}
          value={cond.value ?? ''}
          onChange={(e) => onChange({ ...cond, value: e.target.value })}
          className={cn(selectClass, 'flex-1')}
        >
          <option value="">{options.tags.length ? t('pickTag') : t('noTags')}</option>
          {options.tags.map((tag) => (
            <option key={tag.id} value={tag.id}>
              {tag.name}
            </option>
          ))}
        </select>
      )}
      {kind === 'country' && (
        <select
          aria-label={t('valueLabel')}
          value={cond.value ?? ''}
          onChange={(e) => onChange({ ...cond, value: e.target.value })}
          className={cn(selectClass, 'flex-1')}
        >
          <option value="">{t('pickCountry')}</option>
          {countries.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </select>
      )}
      {kind === 'text' && (
        <input
          aria-label={t('valueLabel')}
          value={cond.value ?? ''}
          onChange={(e) => onChange({ ...cond, value: e.target.value })}
          placeholder={t('valuePlaceholder')}
          maxLength={200}
          className={cn(selectClass, 'flex-1 placeholder:text-muted-foreground')}
        />
      )}
      {kind === 'days' && (
        <div className="flex flex-1 items-center gap-2">
          <input
            aria-label={t('daysLabel')}
            type="number"
            min={1}
            max={3650}
            inputMode="numeric"
            value={cond.value ?? ''}
            onChange={(e) => onChange({ ...cond, value: e.target.value.replace(/\D/g, '').slice(0, 4) })}
            className={cn(selectClass, 'w-20')}
          />
          <span className="text-sm text-muted-foreground">{t('days')}</span>
        </div>
      )}
      {kind === 'none' && <span className="hidden flex-1 sm:block" />}

      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={onRemove}
        aria-label={t('removeRule')}
        className="shrink-0 self-end text-muted-foreground hover:text-destructive sm:self-auto"
      >
        <Trash2 className="size-4" />
      </Button>
    </div>
  );
}
