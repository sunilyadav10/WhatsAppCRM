import { describe, expect, it } from 'vitest';

import {
  buttonTaps,
  estimateCost,
  failureReasons,
  followUpCounts,
  normalizeCategory,
  parseRate,
} from './broadcast-report';
import type { RecipientStatus } from '@/types';

const r = (status: RecipientStatus, extra: { button_text?: string | null; error_message?: string } = {}) => ({
  status,
  ...extra,
});

describe('broadcast report', () => {
  it('counts follow-up groups the same way the database does', () => {
    const counts = followUpCounts([
      r('sent'),
      r('delivered'),
      r('read'),
      r('replied', { button_text: 'Yes' }),
      r('failed'),
      r('pending'),
    ]);
    expect(counts).toEqual({ not_read: 2, read_no_reply: 1, replied: 1, tapped: 1, failed: 1 });
  });

  it('groups button taps without case', () => {
    expect(
      buttonTaps([r('replied', { button_text: 'Yes' }), r('replied', { button_text: 'yes ' }), r('replied', { button_text: 'No' }), r('read')]),
    ).toEqual([
      { label: 'Yes', count: 2 },
      { label: 'No', count: 1 },
    ]);
  });

  it('groups failure reasons that differ only by numbers', () => {
    const rows = failureReasons(
      [
        r('failed', { error_message: '[131026] Message undeliverable: 919810000001' }),
        r('failed', { error_message: '[131026] Message undeliverable: 919810000002' }),
        r('failed'),
        r('sent', { error_message: 'ignored' }),
      ],
      'Unknown',
    );
    expect(rows).toEqual([
      { label: '[131026] Message undeliverable: 919810000001', count: 2 },
      { label: 'Unknown', count: 1 },
    ]);
  });

  it('estimates cost only when a price is set', () => {
    expect(estimateCost(120, null)).toBeNull();
    expect(estimateCost(120, 0.0107)).toBe(1.28);
    expect(estimateCost(0, 0.5)).toBe(0);
  });

  it('parses typed prices', () => {
    expect(parseRate('0,78')).toBe(0.78);
    expect(parseRate(' ')).toBeNull();
    expect(parseRate('abc')).toBe('invalid');
    expect(parseRate('.')).toBe('invalid');
    expect(parseRate('1.23456')).toBe('invalid');
  });

  it('treats unknown template categories as marketing', () => {
    expect(normalizeCategory('UTILITY')).toBe('utility');
    expect(normalizeCategory(null)).toBe('marketing');
  });
});
