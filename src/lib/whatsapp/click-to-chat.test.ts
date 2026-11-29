import { describe, expect, it } from 'vitest';

import { chatButtonSnippet, waMeLink } from './click-to-chat';

describe('waMeLink', () => {
  it('builds a link from any formatted number', () => {
    expect(waMeLink('+91 91510 50709')).toBe('https://wa.me/919151050709');
  });

  it('adds an encoded prefilled message', () => {
    expect(waMeLink('+44 7700 900123', 'Hi, I want to book a room & breakfast')).toBe(
      'https://wa.me/447700900123?text=Hi%2C%20I%20want%20to%20book%20a%20room%20%26%20breakfast',
    );
  });

  it('returns null without a usable number', () => {
    expect(waMeLink(null)).toBeNull();
    expect(waMeLink('123')).toBeNull();
  });
});

describe('chatButtonSnippet', () => {
  const link = 'https://wa.me/447700900123';

  it('produces a single anchor with the link, label and colour', () => {
    const html = chatButtonSnippet({ link, label: 'Chat with us', color: '#E8590C', position: 'right' });
    expect(html.startsWith('<a href="https://wa.me/447700900123"')).toBe(true);
    expect(html).toContain('background:#E8590C');
    expect(html).toContain('right:20px');
    expect(html).toContain('<span>Chat with us</span>');
    expect(html).not.toContain('<script');
  });

  it('escapes the label and rejects odd colours', () => {
    const html = chatButtonSnippet({ link, label: '<b>"Hi"</b>', color: 'red;position:static', position: 'left' });
    expect(html).toContain('&lt;b&gt;&quot;Hi&quot;&lt;/b&gt;');
    expect(html).toContain('background:#25D366');
    expect(html).toContain('left:20px');
  });
});
