'use client';

import { useMemo, useState } from 'react';
import { Check, ChevronsUpDown, Globe, Search, Sparkles } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { countryName, countryOptions } from '@/lib/contacts/country';
import { cn } from '@/lib/utils';

interface CountrySelectProps {
  id?: string;
  value: string | null;
  onChange: (code: string | null) => void;
  /** Country read from the phone number, offered as the first choice. */
  suggested?: string | null;
  disabled?: boolean;
  className?: string;
}

/** Small code chip shown next to a country name (no flag emoji). */
export function CountryCode({ code, className }: { code: string; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-4.5 min-w-6 items-center justify-center rounded border border-border bg-muted px-1 font-mono text-[10px] font-semibold leading-none text-muted-foreground',
        className,
      )}
    >
      {code}
    </span>
  );
}

/**
 * Searchable country picker. Type a name or a two-letter code; Enter
 * picks the first match. The country read from the phone number is
 * pinned at the top so the usual answer is one click away.
 */
export function CountrySelect({
  id,
  value,
  onChange,
  suggested,
  disabled,
  className,
}: CountrySelectProps) {
  const t = useTranslations('Contacts.country');
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const options = useMemo(() => countryOptions(locale), [locale]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) => o.name.toLowerCase().includes(q) || o.code.toLowerCase() === q,
    );
  }, [options, query]);

  const pick = (code: string | null) => {
    onChange(code);
    setOpen(false);
    setQuery('');
  };

  const showSuggestion = !!suggested && suggested !== value && !query.trim();

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery('');
      }}
    >
      <PopoverTrigger
        id={id}
        disabled={disabled}
        className={cn(
          'flex h-9 w-full items-center gap-2 rounded-md border border-border bg-muted px-3 text-left text-sm text-foreground outline-none transition-colors hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60',
          className,
        )}
        aria-label={t('label')}
      >
        {value ? (
          <>
            <CountryCode code={value} />
            <span className="flex-1 truncate">{countryName(value, locale)}</span>
          </>
        ) : (
          <>
            <Globe className="size-4 text-muted-foreground" />
            <span className="flex-1 truncate text-muted-foreground">{t('placeholder')}</span>
          </>
        )}
        <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--anchor-width) min-w-64 gap-0 p-0">
        <div className="flex items-center gap-2 border-b border-border px-3 py-2">
          <Search className="size-3.5 text-muted-foreground" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (filtered[0]) pick(filtered[0].code);
              }
            }}
            placeholder={t('search')}
            aria-label={t('search')}
            className="h-7 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div role="listbox" aria-label={t('label')} className="max-h-64 overflow-y-auto p-1">
          {showSuggestion && (
            <button
              type="button"
              role="option"
              aria-selected={false}
              onClick={() => pick(suggested)}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
            >
              <Sparkles className="size-3.5 text-primary" />
              <span className="flex-1 truncate">
                {t('fromPhone', { country: countryName(suggested, locale) })}
              </span>
              <CountryCode code={suggested} />
            </button>
          )}
          {filtered.length === 0 ? (
            <p className="px-2 py-3 text-center text-xs text-muted-foreground">{t('noMatch')}</p>
          ) : (
            filtered.map((o) => {
              const selected = o.code === value;
              return (
                <button
                  key={o.code}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => pick(o.code)}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted',
                    selected && 'bg-muted font-medium',
                  )}
                >
                  <CountryCode code={o.code} />
                  <span className="flex-1 truncate">{o.name}</span>
                  {selected && <Check className="size-3.5 text-primary" />}
                </button>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
