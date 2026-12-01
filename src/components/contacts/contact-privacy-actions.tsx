'use client';

import { useState } from 'react';
import { ChevronDown, FileDown, Loader2, ShieldCheck, Trash2 } from 'lucide-react';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Contact } from '@/types';

/** What the admin must type to confirm an erase: last 4 digits, else a word. */
export function eraseConfirmCode(contact: Pick<Contact, 'phone'>, fallback: string): string {
  const digits = (contact.phone ?? '').replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : fallback;
}

/**
 * Data requests for one contact (admins): download everything held
 * about them, or erase it.
 */
export function ContactPrivacyActions({
  contact,
  onErased,
}: {
  contact: Contact;
  onErased: () => void;
}) {
  const t = useTranslations('Contacts.privacy');
  const [exporting, setExporting] = useState(false);
  const [eraseOpen, setEraseOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [erasing, setErasing] = useState(false);
  const code = eraseConfirmCode(contact, t('confirmWord'));

  async function exportData() {
    setExporting(true);
    try {
      const res = await fetch(`/api/contacts/${contact.id}/data`);
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const match = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = match?.[1] ?? 'contact-data.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(t('exported'));
    } catch {
      toast.error(t('exportFailed'));
    } finally {
      setExporting(false);
    }
  }

  async function erase() {
    if (typed.trim().toLowerCase() !== code.toLowerCase()) return;
    setErasing(true);
    try {
      const res = await fetch(`/api/contacts/${contact.id}/data`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const result = (await res.json()) as { messages: number; files: number };
      toast.success(t('erased', { messages: result.messages, files: result.files }));
      setEraseOpen(false);
      onErased();
    } catch {
      toast.error(t('eraseFailed'));
    } finally {
      setErasing(false);
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button size="sm" variant="outline" className="border-border" />}>
          {exporting ? <Loader2 className="size-3.5 animate-spin" /> : <ShieldCheck className="size-3.5" />}
          {t('menu')}
          <ChevronDown className="size-3" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64 border-border bg-popover">
          <DropdownMenuGroup>
            <DropdownMenuLabel className="text-xs text-muted-foreground">{t('menuHint')}</DropdownMenuLabel>
            <DropdownMenuItem onClick={() => void exportData()} disabled={exporting} className="text-popover-foreground">
              <FileDown className="size-4" />
              {t('export')}
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                setTyped('');
                setEraseOpen(true);
              }}
              className="text-destructive"
            >
              <Trash2 className="size-4" />
              {t('erase')}
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={eraseOpen} onOpenChange={(open) => !erasing && setEraseOpen(open)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('eraseTitle', { name: contact.name || contact.phone || '' })}</DialogTitle>
            <DialogDescription>{t('eraseDescription')}</DialogDescription>
          </DialogHeader>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            <li>{t('eraseRemoves')}</li>
            <li>{t('eraseKeeps')}</li>
            <li>{t('eraseTip')}</li>
          </ul>
          <div className="space-y-1.5">
            <Label htmlFor="erase-confirm">{t('typeToConfirm', { code })}</Label>
            <Input
              id="erase-confirm"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              onKeyDown={(e) => {
                if (e.key === 'Enter') void erase();
              }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEraseOpen(false)} disabled={erasing}>
              {t('cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => void erase()}
              disabled={erasing || typed.trim().toLowerCase() !== code.toLowerCase()}
            >
              {erasing ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
              {t('eraseConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
