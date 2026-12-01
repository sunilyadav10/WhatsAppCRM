import { describe, expect, it, vi } from 'vitest';

import { adLabel, parseAdReferral, recordAdReferral } from './ad-referral';

const at = new Date('2026-12-01T10:00:00Z');

describe('parseAdReferral', () => {
  it('keeps the known fields and the time received', () => {
    const ref = parseAdReferral(
      {
        source_type: 'ad',
        source_id: '120210',
        source_url: 'https://fb.me/abc',
        headline: 'Winter rooms',
        ctwa_clid: 'clid1',
        unknown: 'dropped',
      },
      at,
    );
    expect(ref).toEqual({
      source_type: 'ad',
      source_id: '120210',
      source_url: 'https://fb.me/abc',
      headline: 'Winter rooms',
      ctwa_clid: 'clid1',
      received_at: at.toISOString(),
    });
  });

  it('drops links that are not web links', () => {
    const ref = parseAdReferral({ source_id: '1', image_url: 'javascript:alert(1)', source_url: 'ftp://x' }, at);
    expect(ref).toEqual({ source_id: '1', received_at: at.toISOString() });
  });

  it('returns null when nothing identifies the ad', () => {
    expect(parseAdReferral(null, at)).toBeNull();
    expect(parseAdReferral('x', at)).toBeNull();
    expect(parseAdReferral({ media_type: 'image', body: 'hi' }, at)).toBeNull();
  });

  it('caps long text', () => {
    const ref = parseAdReferral({ headline: 'h'.repeat(900), body: 'b'.repeat(2000) }, at);
    expect(ref?.headline).toHaveLength(500);
    expect(ref?.body).toHaveLength(1000);
  });
});

describe('adLabel', () => {
  it('prefers the headline, then the id, then the link', () => {
    expect(adLabel({ headline: 'H', source_id: '1' })).toBe('H');
    expect(adLabel({ source_id: '1', source_url: 'https://x' })).toBe('1');
    expect(adLabel({ source_url: 'https://x' })).toBe('https://x');
    expect(adLabel(null)).toBeNull();
    expect(adLabel({})).toBeNull();
  });
});

describe('recordAdReferral', () => {
  it('always sets the latest ad and only fills the first ad when empty', async () => {
    const calls: { update: unknown; filters: unknown[][] }[] = [];
    const db = {
      from: vi.fn(() => {
        const call = { update: null as unknown, filters: [] as unknown[][] };
        calls.push(call);
        const chain = {
          update(v: unknown) {
            call.update = v;
            return chain;
          },
          eq(...args: unknown[]) {
            call.filters.push(['eq', ...args]);
            return chain;
          },
          is(...args: unknown[]) {
            call.filters.push(['is', ...args]);
            return chain;
          },
          then(resolve: (v: { error: null }) => void) {
            resolve({ error: null });
          },
        };
        return chain;
      }),
    };
    const ref = { source_id: '1', received_at: at.toISOString() };
    await recordAdReferral(db as never, 'c1', ref);
    expect(calls).toHaveLength(2);
    expect(calls[0].update).toEqual({ ad_last: ref, ad_last_at: ref.received_at });
    expect(calls[1].update).toEqual({ ad_first: ref });
    expect(calls[1].filters).toContainEqual(['is', 'ad_first', null]);
  });
});
