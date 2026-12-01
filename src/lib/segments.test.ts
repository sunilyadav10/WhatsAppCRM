import { describe, expect, it } from 'vitest';

import {
  changeField,
  changeOperator,
  cleanRules,
  isConditionComplete,
  isRetargetResult,
  newCondition,
  parseRules,
  retargetRules,
  valueKind,
  SEGMENT_FIELDS,
  SEGMENT_FIELD_ORDER,
} from './segments';

describe('segment rules', () => {
  it('offers every field in the picker', () => {
    expect([...SEGMENT_FIELD_ORDER].sort()).toEqual(Object.keys(SEGMENT_FIELDS).sort());
  });

  it('starts a new condition with a usable operator', () => {
    expect(newCondition('tag')).toEqual({ field: 'tag', op: 'has' });
    expect(newCondition('last_inbound')).toEqual({ field: 'last_inbound', op: 'within_days', value: '30' });
    expect(newCondition('broadcast').op).toBe('read_no_reply');
  });

  it('knows which value input to show', () => {
    expect(valueKind({ field: 'tag', op: 'has' })).toBe('tag');
    expect(valueKind({ field: 'name', op: 'is_empty' })).toBe('none');
    expect(valueKind({ field: 'created', op: 'within_days' })).toBe('days');
    expect(valueKind({ field: 'country', op: 'is' })).toBe('country');
    expect(valueKind({ field: 'consent', op: 'opted_out' })).toBe('none');
  });

  it('resets values when the field changes and drops them for valueless operators', () => {
    const cond = { field: 'name' as const, op: 'contains' as const, value: 'ana' };
    expect(changeField(cond, 'tag')).toEqual({ field: 'tag', op: 'has' });
    expect(changeOperator(cond, 'is_empty')).toEqual({ field: 'name', op: 'is_empty' });
    // An operator from another field is ignored.
    expect(changeOperator(cond, 'opted_in')).toBe(cond);
  });

  it('checks completeness', () => {
    expect(isConditionComplete({ field: 'tag', op: 'has' })).toBe(false);
    expect(isConditionComplete({ field: 'tag', op: 'has', value: 't1' })).toBe(true);
    expect(isConditionComplete({ field: 'custom_field', op: 'is', value: 'x' })).toBe(false);
    expect(isConditionComplete({ field: 'broadcast', op: 'replied' })).toBe(false);
    expect(isConditionComplete({ field: 'broadcast', op: 'replied', broadcast_id: 'b' })).toBe(true);
    expect(isConditionComplete({ field: 'created', op: 'within_days', value: '0' })).toBe(false);
    expect(isConditionComplete({ field: 'created', op: 'within_days', value: '7' })).toBe(true);
    expect(isConditionComplete({ field: 'name', op: 'contains', value: '  ' })).toBe(false);
  });

  it('cleans rules before saving', () => {
    const cleaned = cleanRules({
      match: 'any',
      conditions: [
        { field: 'tag', op: 'has' },
        { field: 'name', op: 'contains', value: '  ana ', field_id: 'stray' },
        { field: 'consent', op: 'opted_in', value: 'stray' },
      ],
    });
    expect(cleaned).toEqual({
      match: 'any',
      conditions: [
        { field: 'name', op: 'contains', value: 'ana' },
        { field: 'consent', op: 'opted_in' },
      ],
    });
  });

  it('reads stored rules defensively', () => {
    expect(parseRules(null)).toEqual({ match: 'all', conditions: [] });
    expect(
      parseRules({ match: 'weird', conditions: [{ field: 'nope', op: 'is' }, { field: 'tag', op: 'has', value: 'x' }] }),
    ).toEqual({ match: 'all', conditions: [{ field: 'tag', op: 'has', value: 'x' }] });
  });

  it('builds a retargeting audience', () => {
    expect(retargetRules('b1', 'not_read')).toEqual({
      match: 'all',
      conditions: [{ field: 'broadcast', op: 'not_read', broadcast_id: 'b1' }],
    });
    expect(isRetargetResult('tapped')).toBe(true);
    expect(isRetargetResult('received')).toBe(false);
    expect(isRetargetResult(null)).toBe(false);
  });
});

describe('ad source rules', () => {
  it('needs no value for from_ad and a value for ad_is', () => {
    expect(valueKind({ field: 'ad', op: 'from_ad' })).toBe('none');
    expect(valueKind({ field: 'ad', op: 'ad_is' })).toBe('text');
    expect(isConditionComplete({ field: 'ad', op: 'from_ad' })).toBe(true);
    expect(isConditionComplete({ field: 'ad', op: 'ad_is' })).toBe(false);
    expect(isConditionComplete({ field: 'ad', op: 'ad_is', value: ' Winter ' })).toBe(true);
  });

  it('drops a stale value when switching to a no-value operator', () => {
    const next = changeOperator({ field: 'ad', op: 'ad_is', value: 'Winter' }, 'not_from_ad');
    expect(next).toEqual({ field: 'ad', op: 'not_from_ad' });
    expect(cleanRules({ match: 'all', conditions: [{ field: 'ad', op: 'ad_is', value: ' Winter ' }] })).toEqual({
      match: 'all',
      conditions: [{ field: 'ad', op: 'ad_is', value: 'Winter' }],
    });
  });
});
