import { describe, expect, it } from 'vitest';

import { cleanCode, hasVerifiedFactor, safeNext, tokenAal, twoStepPending } from './two-step';

function token(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${b64({ alg: 'HS256' })}.${b64(payload)}.sig`;
}

describe('two-step helpers', () => {
  it('reads the assurance level from a token', () => {
    expect(tokenAal(token({ aal: 'aal2' }))).toBe('aal2');
    expect(tokenAal(token({ sub: 'x' }))).toBeNull();
    expect(tokenAal('garbage')).toBeNull();
    expect(tokenAal(undefined)).toBeNull();
  });

  it('only counts verified factors', () => {
    expect(hasVerifiedFactor({ factors: [{ status: 'unverified' }] })).toBe(false);
    expect(hasVerifiedFactor({ factors: [{ status: 'verified' }] })).toBe(true);
    expect(hasVerifiedFactor(null)).toBe(false);
  });

  it('is pending only for a verified factor without aal2', () => {
    const user = { factors: [{ status: 'verified' }] };
    expect(twoStepPending(user, token({ aal: 'aal1' }))).toBe(true);
    expect(twoStepPending(user, token({ aal: 'aal2' }))).toBe(false);
    expect(twoStepPending({ factors: [] }, token({ aal: 'aal1' }))).toBe(false);
  });

  it('only returns to paths on this site', () => {
    expect(safeNext('/inbox?c=1')).toBe('/inbox?c=1');
    expect(safeNext('https://evil.example')).toBe('/dashboard');
    expect(safeNext('//evil.example')).toBe('/dashboard');
    expect(safeNext('/\\evil.example')).toBe('/dashboard');
    expect(safeNext('/login/verify')).toBe('/dashboard');
    expect(safeNext(null)).toBe('/dashboard');
  });

  it('keeps six digits', () => {
    expect(cleanCode('12 34 56 78')).toBe('123456');
    expect(cleanCode('ab1')).toBe('1');
  });
});
