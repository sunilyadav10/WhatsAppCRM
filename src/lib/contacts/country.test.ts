import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  CALLING_CODES,
  COUNTRY_CODES,
  countryFromPhone,
  countryName,
  countryOptions,
  normalizeCountry,
} from './country';

describe('countryFromPhone', () => {
  it.each([
    ['447442289498', 'GB'],
    ['+44 7405 492866', 'GB'],
    ['919980415808', 'IN'],
    ['+91 99011 93131', 'IN'],
    ['+1 415 555 0123', 'US'],
    ['+1 416 555 0123', 'CA'],
    ['18765550123', 'JM'],
    ['79161234567', 'RU'],
    ['77011234567', 'KZ'],
    ['37063949836', 'LT'],
    ['971501234567', 'AE'],
    ['61412345678', 'AU'],
  ])('%s -> %s', (phone, country) => {
    expect(countryFromPhone(phone)).toBe(country);
  });

  it('returns null for empty or too-short input', () => {
    expect(countryFromPhone('')).toBeNull();
    expect(countryFromPhone(null)).toBeNull();
    expect(countryFromPhone('+44 12')).toBeNull();
  });
});

describe('normalizeCountry', () => {
  it('accepts codes and English names', () => {
    expect(normalizeCountry('in')).toBe('IN');
    expect(normalizeCountry(' GB ')).toBe('GB');
    expect(normalizeCountry('India')).toBe('IN');
    expect(normalizeCountry('united kingdom')).toBe('GB');
    expect(normalizeCountry('UK')).toBe('GB');
  });

  it('rejects blanks and unknown values', () => {
    expect(normalizeCountry('')).toBeNull();
    expect(normalizeCountry('ZZ')).toBeNull();
    expect(normalizeCountry('Atlantis')).toBeNull();
  });
});

describe('country names', () => {
  it('names a code in the given locale', () => {
    expect(countryName('IN', 'en')).toBe('India');
    expect(countryName('DE', 'es')).toBe('Alemania');
    expect(countryName(null)).toBe('');
  });

  it('offers every code once, sorted by name', () => {
    const options = countryOptions('en');
    expect(options).toHaveLength(COUNTRY_CODES.length);
    const names = options.map((o) => o.name);
    expect([...names].sort((a, b) => a.localeCompare(b, 'en'))).toEqual(names);
  });
});

describe('migration 072 calling codes', () => {
  it('matches CALLING_CODES exactly', () => {
    const sql = readFileSync(
      join(__dirname, '../../../supabase/migrations/072_contact_country.sql'),
      'utf8',
    );
    const inSql = [...sql.matchAll(/\('(\d+)','([A-Z]{2})'\)/g)].map((m) => `${m[1]}=${m[2]}`);
    const inTs = CALLING_CODES.map(([p, c]) => `${p}=${c}`);
    expect(inSql).toEqual(inTs);
  });
});
