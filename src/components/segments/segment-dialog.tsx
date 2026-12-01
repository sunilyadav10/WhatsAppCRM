'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/hooks/use-auth';
import { createClient } from '@/lib/supabase/client';
import { EMPTY_RULES, cleanRules, parseRules, type Segment, type SegmentRules } from '@/lib/segments';
import { SegmentRulesEditor, useSegmentOptions } from './segment-rules-editor';

async function loadSegments(accountId: string): Promise<Segment[]> {
  const { data } = await createClient()
    .from('segments')
    .select('*')
    .eq('account_id', accountId)
    .order('name');
  return ((data ?? []) as Segment[]).map((s) => ({ ...s, rules: parseRules(s.rules) }));
}

/** Saved segments for the current account, in name order. */
export function useSegments() {
  const { accountId } = useAuth();
  const [segments, setSegments] = useState<Segment[]>([]);
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async () => {
    if (!accountId) return;
    setSegments(await loadSegments(accountId));
    setLoaded(true);
  }, [accountId]);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    void loadSegments(accountId).then((rows) => {
      if (cancelled) return;
      setSegments(rows);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  return { segments, loaded, reload };
}

interface SegmentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Editing an existing segment; null to create one. */
  segment: Segment | null;
  /** Rules to start a new segment from (e.g. the audience being built). */
  initialRules?: SegmentRules;
  onSaved: (segment: Segment) => void;
  onDeleted?: (id: string) => void;
}

export function SegmentDialog(props: SegmentDialogProps) {
  // Remount the form each time it opens so it starts from the segment.
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        {props.open && <SegmentForm {...props} />}
      </DialogContent>
    </Dialog>
  );
}

function SegmentForm({ segment, initialRules, onOpenChange, onSaved, onDeleted }: SegmentDialogProps) {
  const t = useTranslations('Segments');
  const { accountId } = useAuth();
  const options = useSegmentOptions();
  const [name, setName] = useState(segment?.name ?? '');
  const [rules, setRules] = useState<SegmentRules>(
    segment?.rules ?? initialRules ?? { ...EMPTY_RULES, conditions: [] },
  );
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const cleaned = cleanRules(rules);
  const canSave = name.trim().length > 0 && cleaned.conditions.length > 0 && !saving;

  async function save() {
    if (!canSave || !accountId) return;
    setSaving(true);
    const db = createClient();
    const payload = { name: name.trim(), rules: cleaned };
    const { data: auth } = await db.auth.getSession();
    const query = segment
      ? db.from('segments').update(payload).eq('id', segment.id).select().single()
      : db
          .from('segments')
          .insert({ ...payload, account_id: accountId, created_by: auth.session?.user.id ?? null })
          .select()
          .single();
    const { data, error } = await query;
    setSaving(false);
    if (error || !data) {
      toast.error(error?.code === '23505' ? t('duplicate') : t('saveFailed'));
      return;
    }
    toast.success(segment ? t('updated') : t('created'));
    onSaved({ ...(data as Segment), rules: parseRules((data as Segment).rules) });
    onOpenChange(false);
  }

  async function remove() {
    if (!segment) return;
    setSaving(true);
    const { error } = await createClient().from('segments').delete().eq('id', segment.id);
    setSaving(false);
    if (error) {
      toast.error(t('deleteFailed'));
      return;
    }
    toast.success(t('deleted', { name: segment.name }));
    onDeleted?.(segment.id);
    onOpenChange(false);
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{segment ? t('editTitle') : t('newTitle')}</DialogTitle>
        <DialogDescription>{t('dialogDescription')}</DialogDescription>
      </DialogHeader>

      <div className="max-h-[60vh] space-y-4 overflow-y-auto pr-1">
        <div className="space-y-1.5">
          <Label htmlFor="segment-name">{t('nameLabel')}</Label>
          <Input
            id="segment-name"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('namePlaceholder')}
            autoFocus
          />
        </div>
        <SegmentRulesEditor rules={rules} onChange={setRules} options={options} />
      </div>

      <DialogFooter className="gap-2 sm:justify-between">
        {segment ? (
          confirmDelete ? (
            <Button variant="destructive" onClick={() => void remove()} disabled={saving}>
              <Trash2 className="size-4" />
              {t('confirmDelete')}
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => setConfirmDelete(true)} className="text-destructive">
              <Trash2 className="size-4" />
              {t('delete')}
            </Button>
          )
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('cancel')}
          </Button>
          <Button onClick={() => void save()} disabled={!canSave}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            {t('save')}
          </Button>
        </div>
      </DialogFooter>
    </>
  );
}
