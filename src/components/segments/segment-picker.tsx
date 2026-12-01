'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Check, ChevronDown, Layers, Megaphone, Pencil, Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Button, buttonVariants } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import type { Segment } from '@/lib/segments';
import { SegmentDialog, useSegments } from './segment-dialog';

interface SegmentPickerProps {
  active: Segment | null;
  onSelect: (segment: Segment | null) => void;
  canEdit: boolean;
}

/** Segments menu for the Contacts list: pick, create, edit. */
export function SegmentPicker({ active, onSelect, canEdit }: SegmentPickerProps) {
  const t = useTranslations('Segments');
  const { segments, reload } = useSegments();
  const [dialog, setDialog] = useState<{ segment: Segment | null } | null>(null);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="outline"
              className={cn(
                'shrink-0 border-border text-muted-foreground hover:bg-muted',
                active && 'border-primary/40 text-foreground',
              )}
            />
          }
        >
          <Layers className="size-4" />
          <span className="max-w-[12rem] truncate">{active ? active.name : t('segments')}</span>
          <ChevronDown className="size-3.5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64 border-border bg-popover">
          <DropdownMenuGroup>
            <DropdownMenuLabel className="text-xs text-muted-foreground">{t('savedSegments')}</DropdownMenuLabel>
            <DropdownMenuItem onClick={() => onSelect(null)} className="text-popover-foreground">
              <Check className={cn('size-4', active ? 'opacity-0' : 'opacity-100')} />
              {t('allContacts')}
            </DropdownMenuItem>
            {segments.length === 0 ? (
              <p className="px-2 py-2 text-xs text-muted-foreground">{t('noSegments')}</p>
            ) : (
              segments.map((seg) => (
                <DropdownMenuItem
                  key={seg.id}
                  onClick={() => onSelect(seg)}
                  className="text-popover-foreground"
                >
                  <Check className={cn('size-4', active?.id === seg.id ? 'opacity-100' : 'opacity-0')} />
                  <span className="truncate">{seg.name}</span>
                </DropdownMenuItem>
              ))
            )}
          </DropdownMenuGroup>
          {canEdit && (
            <>
              <DropdownMenuSeparator className="bg-border" />
              <DropdownMenuItem onClick={() => setDialog({ segment: null })} className="text-popover-foreground">
                <Plus className="size-4" />
                {t('newSegment')}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {active && (
        <div className="flex flex-wrap items-center gap-1.5">
          {canEdit && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setDialog({ segment: active })}
              className="text-muted-foreground"
            >
              <Pencil className="size-3.5" />
              {t('editSegment')}
            </Button>
          )}
          <Link
            href={`/broadcasts/new?segment=${active.id}`}
            className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'text-muted-foreground')}
          >
            <Megaphone className="size-3.5" />
            {t('broadcastToSegment')}
          </Link>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => onSelect(null)}
            aria-label={t('clearSegment')}
            className="text-muted-foreground"
          >
            <X className="size-3.5" />
          </Button>
        </div>
      )}

      <SegmentDialog
        open={!!dialog}
        onOpenChange={(open) => !open && setDialog(null)}
        segment={dialog?.segment ?? null}
        onSaved={(seg) => {
          void reload();
          onSelect(seg);
        }}
        onDeleted={() => {
          void reload();
          onSelect(null);
        }}
      />
    </>
  );
}
