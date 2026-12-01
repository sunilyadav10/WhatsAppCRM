'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { Bot, Contact, Loader2, Tag, Users, CircleCheck } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import { AGENT_ACTIONS, type AgentAction } from '@/lib/ai/agent-actions';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';

const ICONS: Record<AgentAction, LucideIcon> = {
  contact_details: Contact,
  add_tag: Tag,
  route_team: Users,
  close_chat: CircleCheck,
};

/**
 * Settings > AI: what the auto-reply assistant may do besides replying.
 * Each switch saves straight away. Shown once the assistant is set up.
 */
export function AiAgentActionsCard({
  canEdit,
  autoReplyOn,
  configured,
}: {
  canEdit: boolean;
  autoReplyOn: boolean;
  configured: boolean;
}) {
  const t = useTranslations('Settings.aiConfig.actions');
  const [actions, setActions] = useState<AgentAction[] | null>(null);
  const [saving, setSaving] = useState<AgentAction | null>(null);

  useEffect(() => {
    if (!configured) return;
    let cancelled = false;
    fetch('/api/ai/agent-actions')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { actions?: AgentAction[] } | null) => {
        if (!cancelled) setActions(data?.actions ?? []);
      })
      .catch(() => {
        if (!cancelled) setActions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [configured]);

  if (!configured) return null;

  async function toggle(action: AgentAction, on: boolean) {
    if (!actions) return;
    const next = on ? [...actions, action] : actions.filter((a) => a !== action);
    setSaving(action);
    try {
      const res = await fetch('/api/ai/agent-actions', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actions: next }),
      });
      const data = (await res.json().catch(() => ({}))) as { actions?: AgentAction[]; error?: string };
      if (!res.ok) {
        toast.error(data.error ?? t('saveFailed'));
        return;
      }
      setActions(data.actions ?? next);
      toast.success(on ? t('turnedOn', { action: t(`${action}.title`) }) : t('turnedOff', { action: t(`${action}.title`) }));
    } catch {
      toast.error(t('saveFailed'));
    } finally {
      setSaving(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Bot className="size-4 text-primary" aria-hidden />
          {t('title')}
        </CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!autoReplyOn && (
          <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            {t('needsAutoReply')}
          </p>
        )}
        {!actions ? (
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {AGENT_ACTIONS.map((action) => {
              const Icon = ICONS[action];
              const id = `ai-action-${action}`;
              return (
                <li key={action} className="flex items-start gap-3 p-3">
                  <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <label htmlFor={id} className="text-sm font-medium text-foreground">
                      {t(`${action}.title`)}
                    </label>
                    <p className="mt-0.5 text-xs text-muted-foreground">{t(`${action}.hint`)}</p>
                  </div>
                  {saving === action ? (
                    <Loader2 className="mt-1 size-4 animate-spin text-muted-foreground" />
                  ) : (
                    <Switch
                      id={id}
                      checked={actions.includes(action)}
                      disabled={!canEdit || saving !== null}
                      onCheckedChange={(v) => void toggle(action, v)}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">{t('logged')}</p>
      </CardContent>
    </Card>
  );
}
