import { describe, expect, it } from 'vitest';

import en from '../../messages/en.json';
import {
  ACTIVITY_CATEGORIES,
  KNOWN_ACTIONS,
  actionKey,
  activityCategory,
  activityCsv,
  activityValues,
  entityTypesFor,
  groupByDay,
  type ActivityEntry,
} from './activity-log';

function entry(over: Partial<ActivityEntry>): ActivityEntry {
  return {
    id: '1',
    account_id: 'a',
    actor_id: null,
    action: 'contact.created',
    entity_type: 'contact',
    entity_id: 'c',
    entity_label: 'Alex',
    details: {},
    created_at: '2026-12-01T10:00:00Z',
    ...over,
  };
}

describe('activity log helpers', () => {
  it('has a sentence for every known action in English', () => {
    const actions = (en as { Settings: { activity: { actions: Record<string, string> } } }).Settings.activity.actions;
    for (const key of KNOWN_ACTIONS) expect(actions[key], key).toBeTruthy();
    expect(actions.unknown).toBeTruthy();
  });

  it('turns actions into message keys', () => {
    expect(actionKey('contact.opted_in')).toBe('contact_opted_in');
    expect(actionKey('api_key.revoked')).toBe('api_key_revoked');
  });

  it('puts each entity in one category and filters back to it', () => {
    expect(activityCategory({ entity_type: 'conversation' })).toBe('chats');
    expect(activityCategory({ entity_type: 'something_new' })).toBe('settings');
    const all = ACTIVITY_CATEGORIES.flatMap(entityTypesFor);
    expect(new Set(all).size).toBe(all.length);
    expect(entityTypesFor('access')).toEqual(expect.arrayContaining(['member', 'api_key']));
  });

  it('fills sentence values with names, falling back to System', () => {
    const v = activityValues(
      entry({ actor_id: 'u1', details: { to: 'u2', from: 'Old', fields: ['name', 'email'], recipients: 12 } }),
      { u1: 'Dana', u2: 'Sam' },
      'System',
    );
    expect(v).toMatchObject({ actor: 'Dana', label: 'Alex', to: 'Sam', from: 'Old', fields: 'name, email', recipients: 12 });
    expect(activityValues(entry({}), {}, 'System').actor).toBe('System');
  });

  it('groups by local day in order', () => {
    const groups = groupByDay([
      entry({ id: '1', created_at: '2026-12-01T12:00:00' }),
      entry({ id: '2', created_at: '2026-12-01T09:00:00' }),
      entry({ id: '3', created_at: '2026-11-30T09:00:00' }),
    ]);
    expect(groups.map((g) => [g.day, g.entries.length])).toEqual([
      ['2026-12-01', 2],
      ['2026-11-30', 1],
    ]);
  });

  it('writes a CSV that spreadsheets will not run as formulas', () => {
    const csv = activityCsv([{ when: 't', who: '=HYPERLINK("x")', what: 'say "hi"', type: 'x' }]);
    expect(csv.split('\n')[1]).toBe(`"t","'=HYPERLINK(""x"")","say ""hi""","x"`);
  });
});
