'use client';

// ============================================================
// Settings > WhatsApp > Numbers.
//
// Lists every WhatsApp number on the account, main number first.
// Admins can add a number (typed IDs, or one click through Facebook
// when Embedded Signup is set up), rename one, make one the main
// number, or disconnect an extra one. Each chat replies from the
// number the customer wrote to; the main number is the fallback and
// sends broadcasts and new chats.
// ============================================================

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { Loader2, MousePointerClick, Pencil, Plus, Smartphone, Star, Trash2 } from 'lucide-react';

import { useAuth } from '@/hooks/use-auth';
import { readSignupMessage } from '@/lib/whatsapp/signup-message';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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

interface NumberRow {
  id: string;
  phone_number_id: string;
  display_phone: string | null;
  waba_id: string | null;
  label: string | null;
  is_primary: boolean;
  status: string | null;
  registered_at: string | null;
}

interface SignupSettings {
  enabled: boolean;
  appId: string | null;
  configId: string | null;
  graphVersion: string;
}

async function readError(res: Response, fallback: string): Promise<string> {
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  return data.error ?? fallback;
}

// ---- Facebook SDK (one-click connection) --------------------------------

interface FbLoginResponse {
  authResponse?: { code?: string } | null;
}
interface FbSdk {
  init(opts: Record<string, unknown>): void;
  login(cb: (res: FbLoginResponse) => void, opts: Record<string, unknown>): void;
}
declare global {
  interface Window {
    FB?: FbSdk;
    fbAsyncInit?: () => void;
  }
}

let sdkPromise: Promise<FbSdk> | null = null;
function loadFacebookSdk(appId: string, version: string): Promise<FbSdk> {
  if (window.FB) return Promise.resolve(window.FB);
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise<FbSdk>((resolve, reject) => {
    window.fbAsyncInit = () => {
      if (!window.FB) return reject(new Error('sdk'));
      window.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version });
      resolve(window.FB);
    };
    const script = document.createElement('script');
    script.src = 'https://connect.facebook.net/en_US/sdk.js';
    script.async = true;
    script.defer = true;
    script.crossOrigin = 'anonymous';
    script.onerror = () => {
      sdkPromise = null;
      reject(new Error('sdk'));
    };
    document.body.appendChild(script);
  });
  return sdkPromise;
}

// ---- Card ---------------------------------------------------------------

export function WhatsAppNumbersCard() {
  const t = useTranslations('Settings.numbers');
  const { canManageMembers } = useAuth();
  const [numbers, setNumbers] = useState<NumberRow[] | null>(null);
  const [max, setMax] = useState(10);
  const [signup, setSignup] = useState<SignupSettings | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [oneClick, setOneClick] = useState(false);
  const [renaming, setRenaming] = useState<NumberRow | null>(null);
  const [removing, setRemoving] = useState<NumberRow | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/whatsapp/numbers', { cache: 'no-store' });
    const data = (await res.json().catch(() => ({}))) as { numbers?: NumberRow[]; max?: number };
    setNumbers(res.ok ? (data.numbers ?? []) : []);
    if (data.max) setMax(data.max);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/whatsapp/numbers', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { numbers: [] }))
      .then((data: { numbers?: NumberRow[]; max?: number }) => {
        if (cancelled) return;
        setNumbers(data.numbers ?? []);
        if (data.max) setMax(data.max);
      })
      .catch(() => {
        if (!cancelled) setNumbers([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!canManageMembers) return;
    let cancelled = false;
    fetch('/api/whatsapp/embedded-signup', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: SignupSettings | null) => {
        if (!cancelled) setSignup(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [canManageMembers]);

  async function makePrimary(n: NumberRow) {
    setBusy(`primary:${n.id}`);
    try {
      const res = await fetch(`/api/whatsapp/numbers/${n.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ make_primary: true }),
      });
      if (!res.ok) {
        toast.error(await readError(res, t('saveFailed')));
        return;
      }
      toast.success(t('madePrimary'));
      void load();
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!removing) return;
    setBusy(`remove:${removing.id}`);
    try {
      const res = await fetch(`/api/whatsapp/numbers/${removing.id}`, { method: 'DELETE' });
      if (!res.ok) {
        toast.error(await readError(res, t('saveFailed')));
        return;
      }
      toast.success(t('removed'));
      setRemoving(null);
      void load();
    } finally {
      setBusy(null);
    }
  }

  const list = numbers ?? [];
  const atLimit = list.length >= max;
  const showOneClick = canManageMembers && signup?.enabled === true;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Smartphone className="size-5 text-primary" aria-hidden />
          {t('title')}
        </CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {numbers === null ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            {t('loading')}
          </div>
        ) : list.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {list.map((n, i) => (
              <li key={n.id} className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-medium">
                      {n.label || (n.is_primary ? t('mainName') : t('extraName', { n: i + 1 }))}
                    </span>
                    {n.is_primary && (
                      <Badge variant="secondary" className="gap-1">
                        <Star className="size-3" aria-hidden />
                        {t('main')}
                      </Badge>
                    )}
                    <Badge variant={n.status === 'connected' ? 'outline' : 'destructive'}>
                      {n.status === 'connected' ? t('connected') : t('notConnected')}
                    </Badge>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {n.display_phone ? `${n.display_phone} · ` : ''}
                    {t('idLine', { id: n.phone_number_id })}
                  </p>
                </div>
                {canManageMembers && (
                  <div className="flex flex-wrap gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setRenaming(n)}>
                      <Pencil className="size-4" aria-hidden />
                      {t('rename')}
                    </Button>
                    {!n.is_primary && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy !== null}
                        onClick={() => void makePrimary(n)}
                      >
                        {busy === `primary:${n.id}` ? (
                          <Loader2 className="size-4 animate-spin" aria-hidden />
                        ) : (
                          <Star className="size-4" aria-hidden />
                        )}
                        {t('makePrimary')}
                      </Button>
                    )}
                    {!n.is_primary && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        onClick={() => setRemoving(n)}
                      >
                        <Trash2 className="size-4" aria-hidden />
                        {t('remove')}
                      </Button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        <p className="text-xs text-muted-foreground">{t('howReplies')}</p>

        {canManageMembers ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            {showOneClick && (
              <Button onClick={() => setOneClick(true)} disabled={atLimit}>
                <MousePointerClick className="size-4" aria-hidden />
                {t('oneClick')}
              </Button>
            )}
            <Button variant={showOneClick ? 'outline' : 'default'} onClick={() => setAdding(true)} disabled={atLimit}>
              <Plus className="size-4" aria-hidden />
              {t('add')}
            </Button>
            {atLimit && <p className="self-center text-xs text-muted-foreground">{t('limit', { max })}</p>}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">{t('adminOnlyHint')}</p>
        )}
      </CardContent>

      <AddNumberDialog open={adding} onOpenChange={setAdding} onAdded={() => void load()} />
      {signup?.enabled && signup.appId && signup.configId && (
        <OneClickDialog
          open={oneClick}
          onOpenChange={setOneClick}
          settings={signup}
          onAdded={() => void load()}
        />
      )}
      <RenameDialog number={renaming} onClose={() => setRenaming(null)} onSaved={() => void load()} />

      <Dialog open={removing !== null} onOpenChange={(o) => !o && setRemoving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('removeTitle')}</DialogTitle>
            <DialogDescription>{t('removeBody')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoving(null)}>
              {t('cancel')}
            </Button>
            <Button variant="destructive" disabled={busy !== null} onClick={() => void remove()}>
              {busy?.startsWith('remove:') && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {t('removeConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

// ---- Dialogs ------------------------------------------------------------

function AddNumberDialog({
  open,
  onOpenChange,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded: () => void;
}) {
  const t = useTranslations('Settings.numbers');
  const [form, setForm] = useState({ label: '', phone_number_id: '', waba_id: '', access_token: '', pin: '' });
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  const valid =
    /^\d+$/.test(form.phone_number_id.trim()) &&
    /^\d+$/.test(form.waba_id.trim()) &&
    form.access_token.trim() !== '' &&
    (form.pin === '' || /^\d{6}$/.test(form.pin));

  async function save() {
    setSaving(true);
    try {
      const res = await fetch('/api/whatsapp/numbers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (!res.ok) {
        toast.error(await readError(res, t('saveFailed')));
        return;
      }
      toast.success(t('added'));
      setForm({ label: '', phone_number_id: '', waba_id: '', access_token: '', pin: '' });
      onOpenChange(false);
      onAdded();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('addTitle')}</DialogTitle>
          <DialogDescription>{t('addBody')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="num-label">{t('label')}</Label>
            <Input id="num-label" value={form.label} onChange={set('label')} maxLength={60} placeholder={t('labelPlaceholder')} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="num-phone">{t('phoneId')}</Label>
              <Input id="num-phone" inputMode="numeric" value={form.phone_number_id} onChange={set('phone_number_id')} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="num-waba">{t('wabaId')}</Label>
              <Input id="num-waba" inputMode="numeric" value={form.waba_id} onChange={set('waba_id')} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="num-token">{t('token')}</Label>
            <Input id="num-token" type="password" autoComplete="off" value={form.access_token} onChange={set('access_token')} />
            <p className="text-xs text-muted-foreground">{t('tokenHint')}</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="num-pin">{t('pin')}</Label>
            <Input id="num-pin" inputMode="numeric" maxLength={6} value={form.pin} onChange={set('pin')} />
            <p className="text-xs text-muted-foreground">{t('pinHint')}</p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('cancel')}
          </Button>
          <Button disabled={!valid || saving} onClick={() => void save()}>
            {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {t('addConfirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function OneClickDialog({
  open,
  onOpenChange,
  settings,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: SignupSettings;
  onAdded: () => void;
}) {
  const t = useTranslations('Settings.numbers');
  const [label, setLabel] = useState('');
  const [pin, setPin] = useState('');
  const [working, setWorking] = useState(false);
  const session = useRef<{ phoneNumberId: string; wabaId: string } | null>(null);
  const cancelled = useRef(false);

  useEffect(() => {
    function onMessage(e: MessageEvent) {
      const result = readSignupMessage(e.origin, e.data);
      if (result === 'cancel') cancelled.current = true;
      else if (result) session.current = result;
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  async function finish(code: string) {
    // The popup posts the picked number just before the login callback;
    // give it a moment in case the order flips.
    for (let i = 0; i < 20 && !session.current; i++) {
      await new Promise((r) => setTimeout(r, 150));
    }
    const picked = session.current;
    if (!picked) {
      toast.error(t('oneClickNoNumber'));
      return;
    }
    const res = await fetch('/api/whatsapp/embedded-signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, phone_number_id: picked.phoneNumberId, waba_id: picked.wabaId, pin, label }),
    });
    if (!res.ok) {
      toast.error(await readError(res, t('saveFailed')));
      return;
    }
    toast.success(t('added'));
    setLabel('');
    setPin('');
    onOpenChange(false);
    onAdded();
  }

  async function start() {
    if (!settings.appId || !settings.configId) return;
    setWorking(true);
    session.current = null;
    cancelled.current = false;
    try {
      const FB = await loadFacebookSdk(settings.appId, settings.graphVersion);
      const code = await new Promise<string | null>((resolve) => {
        FB.login((res) => resolve(res.authResponse?.code ?? null), {
          config_id: settings.configId,
          response_type: 'code',
          override_default_response_type: true,
          extras: { setup: {}, sessionInfoVersion: '3' },
        });
      });
      if (!code) {
        if (!cancelled.current) toast.error(t('oneClickCancelled'));
        return;
      }
      await finish(code);
    } catch {
      toast.error(t('oneClickSdkFailed'));
    } finally {
      setWorking(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('oneClickTitle')}</DialogTitle>
          <DialogDescription>{t('oneClickBody')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="oc-label">{t('label')}</Label>
            <Input id="oc-label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} placeholder={t('labelPlaceholder')} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="oc-pin">{t('pinRequired')}</Label>
            <Input id="oc-pin" inputMode="numeric" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value)} />
            <p className="text-xs text-muted-foreground">{t('pinChooseHint')}</p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('cancel')}
          </Button>
          <Button disabled={!/^\d{6}$/.test(pin) || working} onClick={() => void start()}>
            {working ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <MousePointerClick className="size-4" aria-hidden />}
            {t('oneClickStart')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RenameDialog({
  number,
  onClose,
  onSaved,
}: {
  number: NumberRow | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('Settings.numbers');
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [forId, setForId] = useState<string | null>(null);
  if (number && number.id !== forId) {
    setForId(number.id);
    setValue(number.label ?? '');
  }

  async function save() {
    if (!number) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/whatsapp/numbers/${number.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: value }),
      });
      if (!res.ok) {
        toast.error(await readError(res, t('saveFailed')));
        return;
      }
      toast.success(t('renamed'));
      onClose();
      onSaved();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={number !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('renameTitle')}</DialogTitle>
          <DialogDescription>{t('renameBody')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="num-rename">{t('label')}</Label>
          <Input id="num-rename" value={value} onChange={(e) => setValue(e.target.value)} maxLength={60} placeholder={t('labelPlaceholder')} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button disabled={saving} onClick={() => void save()}>
            {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {t('save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
