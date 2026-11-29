import { describe, expect, it } from 'vitest';

import {
  awayMessageFor,
  defaultBusinessHours,
  isOpenAt,
  localDayAndMinutes,
  parseBusinessHours,
} from './business-hours';

// 2026-11-30 is a Monday.
const MON_10_UTC = new Date('2026-11-30T10:00:00Z');
const MON_20_UTC = new Date('2026-11-30T20:00:00Z');
const SAT_10_UTC = new Date('2026-12-05T10:00:00Z');

describe('parseBusinessHours', () => {
  it('accepts a valid week and fills missing days as closed', () => {
    const h = parseBusinessHours({ timezone: 'Europe/London', days: { mon: [{ from: '09:00', to: '17:00' }] } });
    expect(h?.days.mon).toEqual([{ from: '09:00', to: '17:00' }]);
    expect(h?.days.sun).toEqual([]);
  });

  it('rejects bad zones, bad clocks and backwards ranges', () => {
    expect(parseBusinessHours(null)).toBeNull();
    expect(parseBusinessHours({ timezone: 'Mars/Base', days: {} })).toBeNull();
    expect(parseBusinessHours({ timezone: 'UTC', days: { mon: [{ from: '9am', to: '17:00' }] } })).toBeNull();
    expect(parseBusinessHours({ timezone: 'UTC', days: { mon: [{ from: '18:00', to: '09:00' }] } })).toBeNull();
  });
});

describe('isOpenAt', () => {
  const hours = defaultBusinessHours('UTC');

  it('is open inside a weekday range and closed outside it', () => {
    expect(isOpenAt(hours, MON_10_UTC)).toBe(true);
    expect(isOpenAt(hours, MON_20_UTC)).toBe(false);
    expect(isOpenAt(hours, SAT_10_UTC)).toBe(false);
  });

  it('treats the closing minute as closed', () => {
    expect(isOpenAt(hours, new Date('2026-11-30T18:00:00Z'))).toBe(false);
    expect(isOpenAt(hours, new Date('2026-11-30T17:59:00Z'))).toBe(true);
  });

  it('uses the business time zone, not UTC', () => {
    // 20:00 UTC Monday is 01:30 Tuesday in Kolkata: closed. 04:00 UTC is 09:30 there: open.
    const kolkata = defaultBusinessHours('Asia/Kolkata');
    expect(localDayAndMinutes(MON_20_UTC, 'Asia/Kolkata')).toEqual({ day: 'tue', minutes: 90 });
    expect(isOpenAt(kolkata, MON_20_UTC)).toBe(false);
    expect(isOpenAt(kolkata, new Date('2026-11-30T04:00:00Z'))).toBe(true);
  });

  it('no hours set means always open', () => {
    expect(isOpenAt(null, SAT_10_UTC)).toBe(true);
  });
});

describe('awayMessageFor', () => {
  const row = {
    business_hours: defaultBusinessHours('UTC'),
    away_message_enabled: true,
    away_message: '  We are closed.  ',
  };

  it('returns the trimmed text only while closed', () => {
    expect(awayMessageFor(row, MON_20_UTC)).toBe('We are closed.');
    expect(awayMessageFor(row, MON_10_UTC)).toBeNull();
  });

  it('returns null when switched off, empty, or no hours', () => {
    expect(awayMessageFor({ ...row, away_message_enabled: false }, MON_20_UTC)).toBeNull();
    expect(awayMessageFor({ ...row, away_message: '  ' }, MON_20_UTC)).toBeNull();
    expect(awayMessageFor({ ...row, business_hours: null }, MON_20_UTC)).toBeNull();
    expect(awayMessageFor(null, MON_20_UTC)).toBeNull();
  });
});
