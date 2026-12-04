import type { Notification } from '@/types';
import type { Translate } from '@/lib/i18n/translate';

/** Localize system notifications without rewriting stored text or personal names. */
export function notificationText(
  notification: Pick<Notification, 'type' | 'title' | 'body'>,
  names: { actor?: string | null; contact?: string | null },
  t: Translate
): { title: string; body: string | undefined } {
  if (notification.type === 'mention') {
    return {
      title: t('mentionTitle', { actor: names.actor || t('unknownActor') }),
      body: notification.body ?? undefined,
    };
  }
  if (notification.type === 'snooze_ended') {
    return {
      title: t('snoozeEndedTitle'),
      body: t('snoozeEndedBody', { contact: names.contact || notification.body || t('unknownContact') }),
    };
  }
  if (notification.type === 'ai_handoff') {
    // The body is the reason note written when the assistant stopped.
    return { title: t('aiHandoffTitle'), body: notification.body ?? undefined };
  }
  if (notification.type !== 'conversation_assigned') {
    return { title: notification.title, body: notification.body };
  }
  return {
    title: t('assignedTitle'),
    body: t('assignedBody', {
      actor: names.actor || t('unknownActor'),
      contact: names.contact || t('unknownContact'),
    }),
  };
}
