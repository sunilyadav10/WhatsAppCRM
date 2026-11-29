// ============================================================
// Branded email layout (Laurel theme).
//
// One table-based, inline-styled shell shared by every email the
// product sends: the app's own emails (team invite, welcome) and the
// Supabase Auth templates in supabase/templates/ (generated from this
// same file, see auth-templates.ts).
//
// Email clients ignore <style> blocks, CSS variables and flexbox in
// places, so everything here is tables + inline styles + web-safe
// fonts. Colours come from the Laurel palette in globals.css.
// ============================================================

import { BRAND } from '@/lib/brand';

export const EMAIL_COLORS = {
  ember: '#F04837',
  saffron: '#FBAF40',
  navy: '#172036',
  button: '#C23E22',
  text: '#2B3245',
  muted: '#6B7280',
  page: '#F6F3EE',
  card: '#FFFFFF',
  rule: '#ECE6DC',
} as const;

const FONT =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

/** Escape text for safe use inside HTML text and attribute values. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface EmailLayoutInput {
  /** Hidden one-line summary shown in the inbox list. Plain text. */
  preheader: string;
  /** Main heading. Plain text. */
  heading: string;
  /**
   * Body paragraphs. Plain text, escaped here, unless `rawHtml` is
   * set (used only for Supabase template placeholders like
   * `{{ .Token }}` that must reach the output untouched).
   */
  paragraphs: string[];
  button?: { label: string; url: string };
  /** One-time code shown large under the paragraphs. */
  code?: string;
  /** Small print under the button (e.g. "Didn't ask for this?"). */
  footnote?: string;
  /** Absolute URL of the logo. Omit to show the wordmark only. */
  logoUrl?: string | null;
  /** Pass values through without escaping (template placeholders). */
  rawHtml?: boolean;
}

export function renderEmailHtml(input: EmailLayoutInput): string {
  const esc = input.rawHtml ? (s: string) => s : escapeHtml;
  const c = EMAIL_COLORS;

  const logo = input.logoUrl
    ? `<img src="${esc(input.logoUrl)}" width="36" height="36" alt="" style="display:block;border:0;outline:none;width:36px;height:36px;">`
    : '';

  const paragraphs = input.paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 16px 0;font-family:${FONT};font-size:15px;line-height:24px;color:${c.text};">${esc(p)}</p>`,
    )
    .join('\n              ');

  const button = input.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px 0;">
                <tr>
                  <td align="center" bgcolor="${c.button}" style="border-radius:8px;">
                    <a href="${esc(input.button.url)}" target="_blank" style="display:inline-block;padding:13px 26px;font-family:${FONT};font-size:15px;font-weight:600;line-height:20px;color:#FFFFFF;text-decoration:none;border-radius:8px;">${esc(input.button.label)}</a>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 16px 0;font-family:${FONT};font-size:13px;line-height:20px;color:${c.muted};">If the button does not work, copy this link into your browser:<br><a href="${esc(input.button.url)}" style="color:${c.button};word-break:break-all;">${esc(input.button.url)}</a></p>`
    : '';

  const code = input.code
    ? `<p style="margin:4px 0 20px 0;padding:14px 18px;background-color:${c.page};border-radius:8px;font-family:'SFMono-Regular', Consolas, 'Liberation Mono', monospace;font-size:26px;font-weight:700;letter-spacing:6px;color:${c.navy};text-align:center;">${esc(input.code)}</p>`
    : '';

  const footnote = input.footnote
    ? `<p style="margin:16px 0 0 0;padding-top:16px;border-top:1px solid ${c.rule};font-family:${FONT};font-size:13px;line-height:20px;color:${c.muted};">${esc(input.footnote)}</p>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${esc(input.heading)}</title>
</head>
<body style="margin:0;padding:0;background-color:${c.page};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(input.preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${c.page};">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
          <tr>
            <td style="padding:0 4px 16px 4px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  ${logo ? `<td style="padding-right:10px;vertical-align:middle;">${logo}</td>` : ''}
                  <td style="vertical-align:middle;font-family:${FONT};font-size:18px;font-weight:700;color:${c.navy};">${escapeHtml(BRAND.name)}</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="background-color:${c.card};border-radius:12px;overflow:hidden;">
              <div style="height:4px;line-height:4px;font-size:4px;background-color:${c.ember};background-image:linear-gradient(90deg, ${c.ember}, ${c.saffron});">&nbsp;</div>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="padding:32px 32px 28px 32px;">
              <h1 style="margin:0 0 16px 0;font-family:${FONT};font-size:22px;line-height:30px;font-weight:700;color:${c.navy};">${esc(input.heading)}</h1>
              ${paragraphs}
              ${code}
              ${button}
              ${footnote}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:20px 8px 0 8px;font-family:${FONT};font-size:12px;line-height:18px;color:${c.muted};">
              ${escapeHtml(BRAND.name)} by <a href="${BRAND.ownerUrl}" style="color:${c.muted};text-decoration:underline;">${escapeHtml(BRAND.ownerFull)}</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`;
}

/** Plain-text twin of {@link renderEmailHtml}, for clients that prefer it. */
export function renderEmailText(input: EmailLayoutInput): string {
  const parts = [input.heading, '', ...input.paragraphs.flatMap((p) => [p, ''])];
  if (input.code) parts.push(input.code, '');
  if (input.button) parts.push(`${input.button.label}: ${input.button.url}`, '');
  if (input.footnote) parts.push(input.footnote, '');
  parts.push(`${BRAND.name} by ${BRAND.ownerFull}`);
  return parts.join('\n');
}
