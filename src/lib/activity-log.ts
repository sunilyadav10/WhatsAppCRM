/**
 * Activity log (migration 075): helpers shared by the Settings screen,
 * its CSV export and tests. Rows are written by database triggers and
 * by server code; this module only reads and words them.
 */

export interface ActivityEntry {
  id: string;
  account_id: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  entity_label: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export type ActivityCategory = 'contacts' | 'chats' | 'broadcasts' | 'automation' | 'access' | 'settings';

export const ACTIVITY_CATEGORIES: ActivityCategory[] = [
  'contacts',
  'chats',
  'broadcasts',
  'automation',
  'access',
  'settings',
];

const CATEGORY_BY_ENTITY: Record<string, ActivityCategory> = {
  contact: 'contacts',
  tag: 'contacts',
  segment: 'contacts',
  conversation: 'chats',
  team: 'chats',
  broadcast: 'broadcasts',
  automation: 'automation',
  flow: 'automation',
  member: 'access',
  api_key: 'access',
  whatsapp: 'settings',
};

export function activityCategory(entry: Pick<ActivityEntry, 'entity_type'>): ActivityCategory {
  return CATEGORY_BY_ENTITY[entry.entity_type] ?? 'settings';
}

/** Entity types in a category, for filtering in the query. */
export function entityTypesFor(category: ActivityCategory): string[] {
  return Object.entries(CATEGORY_BY_ENTITY)
    .filter(([, c]) => c === category)
    .map(([type]) => type);
}

/** Message key for an action: "contact.created" -> "contact_created". */
export function actionKey(action: string): string {
  return action.replace(/[^a-z0-9]+/gi, '_').toLowerCase();
}

/** Known action keys; anything else is shown with a generic sentence. */
export const KNOWN_ACTIONS = new Set([
  'contact_created',
  'contact_updated',
  'contact_deleted',
  'contact_opted_in',
  'contact_opted_out',
  'contact_exported',
  'contact_erased',
  'conversation_assigned',
  'conversation_unassigned',
  'conversation_closed',
  'conversation_reopened',
  'conversation_team_changed',
  'broadcast_created',
  'broadcast_sending',
  'broadcast_scheduled',
  'broadcast_deleted',
  'broadcast_renamed',
  'automation_created',
  'automation_renamed',
  'automation_activated',
  'automation_paused',
  'automation_deleted',
  'flow_created',
  'flow_renamed',
  'flow_status_changed',
  'flow_deleted',
  'api_key_created',
  'api_key_revoked',
  'api_key_deleted',
  'api_key_renamed',
  'tag_created',
  'tag_renamed',
  'tag_deleted',
  'segment_created',
  'segment_renamed',
  'segment_deleted',
  'team_created',
  'team_renamed',
  'team_deleted',
  'member_joined',
  'member_removed',
  'member_role_changed',
  'member_two_step_reset',
  'ai_tagged',
  'ai_routed',
  'ai_closed',
  'whatsapp_connected',
  'whatsapp_updated',
]);

function str(value: unknown): string {
  return typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value);
}

/**
 * Values for the sentence. `names` maps user ids (and team ids) to
 * display names; unknown ids are left blank so the sentence still reads.
 */
export function activityValues(
  entry: ActivityEntry,
  names: Record<string, string>,
  systemName: string,
): Record<string, string | number> {
  const d = entry.details ?? {};
  const name = (id: unknown) => (typeof id === 'string' ? names[id] ?? '' : '');
  return {
    actor: entry.actor_id ? names[entry.actor_id] ?? systemName : systemName,
    label: entry.entity_label ?? '',
    to: name(d.to) || str(d.to),
    from: name(d.from) || str(d.from),
    fields: Array.isArray(d.fields) ? (d.fields as unknown[]).map(str).join(', ') : '',
    recipients: typeof d.recipients === 'number' ? d.recipients : Number(d.recipients ?? 0) || 0,
    role: str(d.role),
    messages: Number(d.messages ?? 0) || 0,
    files: Number(d.files ?? 0) || 0,
  };
}

/** Group entries by local calendar day, newest first (keeps input order). */
export function groupByDay(entries: ActivityEntry[]): { day: string; entries: ActivityEntry[] }[] {
  const groups: { day: string; entries: ActivityEntry[] }[] = [];
  for (const entry of entries) {
    const d = new Date(entry.created_at);
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.entries.push(entry);
    else groups.push({ day, entries: [entry] });
  }
  return groups;
}

export function activityCsv(rows: { when: string; who: string; what: string; type: string }[]): string {
  const q = (v: string) => {
    // Neutralise spreadsheet formulas in exported text.
    const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  return [['When', 'Who', 'What', 'Type'], ...rows.map((r) => [r.when, r.who, r.what, r.type])]
    .map((r) => r.map(q).join(','))
    .join('\n');
}
