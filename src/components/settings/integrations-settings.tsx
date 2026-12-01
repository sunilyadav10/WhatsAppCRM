'use client';

// ============================================================
// Settings > API & integrations: event webhooks for Zapier, Make or
// the account's own server, plus a short guide for both directions.
// Admins manage endpoints; the signing secret is shown once.
// ============================================================

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Copy,
  Loader2,
  Pause,
  Play,
  Plus,
  Send,
  Trash2,
  Webhook,
} from 'lucide-react';

import { WEBHOOK_EVENTS, type WebhookEvent } from '@/lib/webhooks/events';
import { useAuth } from '@/hooks/use-auth';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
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

interface Endpoint {
  id: string;
  url: string;
  events: string[];
  is_active: boolean;
  last_delivery_at: string | null;
  failure_count: number;
  created_at: string;
}

/** Event keys as message keys ("message.received" -> "message_received"). */
function eventKey(e: string): string {
  return e.replace(/\./g, '_');
}

function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname.length > 24 ? `${u.pathname.slice(0, 24)}…` : u.pathname;
    return `${u.host}${path}`;
  } catch {
    return url;
  }
}

async function readError(res: Response, fallback: string): Promise<string> {
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  return data.error ?? fallback;
}

export function IntegrationsSettings() {
  const t = useTranslations('Settings.integrations');
  const { canManageMembers } = useAuth();
  const [endpoints, setEndpoints] = useState<Endpoint[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Endpoint | null>(null);
  const [secret, setSecret] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/integrations/webhooks');
    if (!res.ok) {
      setEndpoints([]);
      return;
    }
    const data = (await res.json()) as { endpoints?: Endpoint[] };
    setEndpoints(data.endpoints ?? []);
  }, []);

  useEffect(() => {
    if (!canManageMembers) return;
    let cancelled = false;
    fetch('/api/integrations/webhooks')
      .then((res) => (res.ok ? res.json() : { endpoints: [] }))
      .then((data: { endpoints?: Endpoint[] }) => {
        if (!cancelled) setEndpoints(data.endpoints ?? []);
      })
      .catch(() => {
        if (!cancelled) setEndpoints([]);
      });
    return () => {
      cancelled = true;
    };
  }, [canManageMembers]);

  async function test(e: Endpoint) {
    setBusy(`test:${e.id}`);
    try {
      const res = await fetch(`/api/integrations/webhooks/${e.id}/test`, { method: 'POST' });
      if (res.ok) toast.success(t('testOk'));
      else toast.error(await readError(res, t('testFailed')));
    } finally {
      setBusy(null);
    }
  }

  async function toggle(e: Endpoint) {
    setBusy(`toggle:${e.id}`);
    try {
      const res = await fetch(`/api/integrations/webhooks/${e.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: !e.is_active }),
      });
      if (!res.ok) {
        toast.error(await readError(res, t('saveFailed')));
        return;
      }
      toast.success(e.is_active ? t('paused') : t('resumed'));
      void load();
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!removing) return;
    setBusy(`remove:${removing.id}`);
    try {
      const res = await fetch(`/api/integrations/webhooks/${removing.id}`, { method: 'DELETE' });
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

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Webhook className="size-4 text-primary" aria-hidden />
            {t('guideTitle')}
          </CardTitle>
          <CardDescription>{t('guideDescription')}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-lg border border-border p-4">
              <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                <ArrowUpFromLine className="size-4 text-primary" aria-hidden />
                {t('outTitle')}
              </p>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-muted-foreground">
                <li>{t('outStep1')}</li>
                <li>{t('outStep2')}</li>
                <li>{t('outStep3')}</li>
              </ol>
            </div>
            <div className="rounded-lg border border-border p-4">
              <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                <ArrowDownToLine className="size-4 text-primary" aria-hidden />
                {t('inTitle')}
              </p>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-muted-foreground">
                <li>{t('inStep1')}</li>
                <li>{t('inStep2')}</li>
                <li>{t('inStep3')}</li>
              </ol>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
          <div className="space-y-1.5">
            <CardTitle className="text-base">{t('hooksTitle')}</CardTitle>
            <CardDescription>{t('hooksDescription')}</CardDescription>
          </div>
          {canManageMembers && (
            <Button size="sm" onClick={() => setAdding(true)} disabled={(endpoints?.length ?? 0) >= 20}>
              <Plus className="size-4" />
              {t('add')}
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {!canManageMembers ? (
            <p className="text-sm text-muted-foreground">{t('adminsOnly')}</p>
          ) : !endpoints ? (
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          ) : endpoints.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
              {t('empty')}
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {endpoints.map((e) => {
                const disabledByFailures = !e.is_active && e.failure_count > 0;
                return (
                  <li key={e.id} className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-mono text-xs text-foreground" title={e.url}>
                          {shortUrl(e.url)}
                        </span>
                        <Badge variant={e.is_active ? 'default' : 'outline'}>
                          {e.is_active ? t('statusActive') : disabledByFailures ? t('statusFailing') : t('statusPaused')}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {e.events.map((ev) => (
                          <span key={ev} className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                            {t(`events.${eventKey(ev)}.label`)}
                          </span>
                        ))}
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {e.last_delivery_at
                          ? t('lastDelivery', { date: new Date(e.last_delivery_at).toLocaleString() })
                          : t('noDelivery')}
                        {e.failure_count > 0 && ` · ${t('failures', { count: e.failure_count })}`}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-1.5">
                      <Button variant="outline" size="sm" onClick={() => void test(e)} disabled={busy !== null}>
                        {busy === `test:${e.id}` ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
                        {t('test')}
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => void toggle(e)} disabled={busy !== null}>
                        {e.is_active ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                        {e.is_active ? t('pause') : t('resume')}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive"
                        onClick={() => setRemoving(e)}
                        disabled={busy !== null}
                        aria-label={t('remove')}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-3 text-xs text-muted-foreground">{t('signatureNote')}</p>
        </CardContent>
      </Card>

      <AddEndpointDialog
        open={adding}
        onOpenChange={setAdding}
        onCreated={(s) => {
          setAdding(false);
          setSecret(s);
          void load();
        }}
      />

      <Dialog open={secret !== null} onOpenChange={(o) => !o && setSecret(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('secretTitle')}</DialogTitle>
            <DialogDescription>{t('secretDescription')}</DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded bg-muted px-2 py-1.5 font-mono text-xs">{secret}</code>
            <Button
              type="button"
              size="icon-sm"
              variant="outline"
              aria-label={t('copy')}
              onClick={() => {
                if (secret) void navigator.clipboard.writeText(secret).then(() => toast.success(t('copied')), () => undefined);
              }}
            >
              <Copy className="size-3.5" />
            </Button>
          </div>
          <DialogFooter>
            <Button onClick={() => setSecret(null)}>{t('done')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={removing !== null} onOpenChange={(o) => !o && setRemoving(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('removeTitle')}</DialogTitle>
            <DialogDescription>{t('removeDescription', { url: removing ? shortUrl(removing.url) : '' })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoving(null)}>
              {t('cancel')}
            </Button>
            <Button variant="destructive" onClick={() => void remove()} disabled={busy !== null}>
              {busy?.startsWith('remove:') && <Loader2 className="size-4 animate-spin" />}
              {t('remove')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function AddEndpointDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (secret: string) => void;
}) {
  const t = useTranslations('Settings.integrations');
  const [url, setUrl] = useState('');
  const [events, setEvents] = useState<WebhookEvent[]>(['message.received']);
  const [saving, setSaving] = useState(false);

  const urlOk = /^https:\/\/[^\s/$.?#].[^\s]*$/i.test(url.trim());

  function close(next: boolean) {
    onOpenChange(next);
    if (!next) {
      setUrl('');
      setEvents(['message.received']);
    }
  }

  async function save() {
    setSaving(true);
    try {
      const res = await fetch('/api/integrations/webhooks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url.trim(), events }),
      });
      const data = (await res.json().catch(() => ({}))) as { secret?: string; error?: string };
      if (!res.ok || !data.secret) {
        toast.error(data.error ?? t('saveFailed'));
        return;
      }
      toast.success(t('added'));
      setUrl('');
      setEvents(['message.received']);
      onCreated(data.secret);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('addTitle')}</DialogTitle>
          <DialogDescription>{t('addDescription')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="hook-url">{t('urlLabel')}</Label>
            <Input
              id="hook-url"
              value={url}
              placeholder="https://hooks.zapier.com/hooks/catch/…"
              onChange={(e) => setUrl(e.target.value)}
              aria-invalid={url !== '' && !urlOk}
            />
            <p className="text-xs text-muted-foreground">{t('urlHint')}</p>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-foreground">{t('eventsLabel')}</legend>
            {WEBHOOK_EVENTS.map((ev) => {
              const id = `hook-ev-${eventKey(ev)}`;
              return (
                <div key={ev} className="flex items-start gap-2.5">
                  <Checkbox
                    id={id}
                    checked={events.includes(ev)}
                    onCheckedChange={(v) =>
                      setEvents((cur) => (v ? [...cur, ev] : cur.filter((x) => x !== ev)))
                    }
                  />
                  <label htmlFor={id} className="text-sm leading-tight">
                    <span className="text-foreground">{t(`events.${eventKey(ev)}.label`)}</span>
                    <span className="block text-xs text-muted-foreground">{t(`events.${eventKey(ev)}.hint`)}</span>
                  </label>
                </div>
              );
            })}
          </fieldset>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => close(false)} disabled={saving}>
            {t('cancel')}
          </Button>
          <Button onClick={() => void save()} disabled={!urlOk || events.length === 0 || saving}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            {t('addSave')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
