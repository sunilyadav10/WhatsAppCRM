import { describe, expect, it } from 'vitest';

import {
  DEFAULT_OPT_OUT_KEYWORDS,
  MAX_KEYWORDS,
  cleanKeywordList,
  matchConsentKeyword,
  normalizeKeyword,
  settingsFromRow,
} from './keywords';

const defaults = settingsFromRow(null);

describe('normalizeKeyword', () => {
  it('upper-cases, trims, collapses spaces and drops edge punctuation', () => {
    expect(normalizeKeyword('  stop!! ')).toBe('STOP');
    expect(normalizeKeyword('opt   out.')).toBe('OPT OUT');
    expect(normalizeKeyword('"Unsubscribe"')).toBe('UNSUBSCRIBE');
  });
});

describe('matchConsentKeyword', () => {
  it('matches opt-out and opt-in words as the whole message', () => {
    expect(matchConsentKeyword('Stop', defaults)).toBe('opt_out');
    expect(matchConsentKeyword('stop.', defaults)).toBe('opt_out');
    expect(matchConsentKeyword('BAJA', defaults)).toBe('opt_out');
    expect(matchConsentKeyword('start', defaults)).toBe('opt_in');
    expect(matchConsentKeyword('수신거부', defaults)).toBe('opt_out');
  });

  it('ignores the word inside a sentence', () => {
    expect(matchConsentKeyword('please stop by the front desk', defaults)).toBeNull();
    expect(matchConsentKeyword('when does breakfast start?', defaults)).toBeNull();
  });

  it('does not treat CANCEL as an opt-out (guests cancel bookings)', () => {
    expect(matchConsentKeyword('cancel', defaults)).toBeNull();
  });

  it('does nothing when disabled or empty', () => {
    const off = settingsFromRow({ consent_keywords_enabled: false });
    expect(matchConsentKeyword('STOP', off)).toBeNull();
    expect(matchConsentKeyword('', defaults)).toBeNull();
    expect(matchConsentKeyword(null, defaults)).toBeNull();
  });

  it('uses custom lists when the account has them', () => {
    const custom = settingsFromRow({ opt_out_keywords: ['PARE'], opt_in_keywords: ['VOLTE'] });
    expect(matchConsentKeyword('pare', custom)).toBe('opt_out');
    expect(matchConsentKeyword('volte', custom)).toBe('opt_in');
    expect(matchConsentKeyword('stop', custom)).toBeNull();
  });

  it('falls back to defaults for an empty stored list', () => {
    expect(settingsFromRow({ opt_out_keywords: [] }).optOutKeywords).toBe(DEFAULT_OPT_OUT_KEYWORDS);
  });
});

describe('cleanKeywordList', () => {
  it('normalises, de-duplicates and caps the list', () => {
    expect(cleanKeywordList(['stop', 'STOP ', '', 3, 'opt  out'])).toEqual(['STOP', 'OPT OUT']);
    const many = Array.from({ length: MAX_KEYWORDS + 5 }, (_, i) => `W${i}`);
    expect(cleanKeywordList(many)).toHaveLength(MAX_KEYWORDS);
    expect(cleanKeywordList('STOP')).toBeNull();
  });
});
