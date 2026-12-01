'use client';

import { ExternalLink, Megaphone } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { adLabel, type AdReferral } from '@/lib/whatsapp/ad-referral';
import { cn } from '@/lib/utils';
import type { Contact } from '@/types';

/** Which ad brought this contact in (Click to WhatsApp), if any. */
export function AdSource({ contact, className }: { contact: Contact; className?: string }) {
  const t = useTranslations('Contacts.adSource');
  const first = contact.ad_first as AdReferral | null | undefined;
  const last = contact.ad_last as AdReferral | null | undefined;
  if (!first && !last) return null;
  const shown = first ?? last;
  const label = adLabel(shown) ?? t('unknownAd');
  const differentLast = last && first && (last.source_id ?? last.headline) !== (first.source_id ?? first.headline);
  const date = shown?.received_at
    ? new Date(shown.received_at).toLocaleDateString(undefined, { dateStyle: 'medium' })
    : null;

  return (
    <div className={cn('rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-xs', className)}>
      <div className="flex items-start gap-2">
        <Megaphone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-foreground">
            {shown?.source_type === 'post' ? t('fromPost') : t('fromAd')}
          </p>
          <p className="truncate text-muted-foreground" title={label}>
            {shown?.source_url ? (
              <a
                href={shown.source_url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="inline-flex max-w-full items-center gap-1 hover:text-foreground hover:underline"
              >
                <span className="truncate">{label}</span>
                <ExternalLink className="h-3 w-3 shrink-0" aria-hidden />
              </a>
            ) : (
              label
            )}
          </p>
          {date && <p className="text-muted-foreground">{t('firstSeen', { date })}</p>}
          {differentLast && (
            <p className="mt-1 truncate text-muted-foreground" title={adLabel(last) ?? ''}>
              {t('latest', { ad: adLabel(last) ?? t('unknownAd') })}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
