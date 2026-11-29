// ============================================================
// Click-to-chat: wa.me links and a copy-paste website chat button.
// Everything here is plain string building, so it can run in the
// browser and be unit-tested.
// ============================================================

export const MAX_PREFILL_LEN = 500;
export const MAX_BUTTON_LABEL_LEN = 40;

/** https://wa.me/<digits>[?text=...]; null when there is no number. */
export function waMeLink(phone: string | null | undefined, text?: string): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length < 6) return null;
  const msg = (text ?? '').trim().slice(0, MAX_PREFILL_LEN);
  return msg ? `https://wa.me/${digits}?text=${encodeURIComponent(msg)}` : `https://wa.me/${digits}`;
}

function escapeAttr(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const HEX = /^#[0-9a-fA-F]{6}$/;

export interface ChatButtonOptions {
  link: string;
  label: string;
  color: string;
  position: 'right' | 'left';
}

const ICON =
  '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7a2.8 2.8 0 0 0 1.8-1.3 2.3 2.3 0 0 0 .2-1.3c-.1-.1-.3-.2-.5-.3Z"/></svg>';

/**
 * A self-contained floating button for any website: one <a> tag with
 * inline styles, no script and nothing loaded from StayLine.
 */
export function chatButtonSnippet(opts: ChatButtonOptions): string {
  const color = HEX.test(opts.color) ? opts.color : '#25D366';
  const label = opts.label.trim().slice(0, MAX_BUTTON_LABEL_LEN);
  const side = opts.position === 'left' ? 'left' : 'right';
  const style = [
    'position:fixed',
    'bottom:20px',
    `${side}:20px`,
    'z-index:2147483000',
    'display:inline-flex',
    'align-items:center',
    'gap:8px',
    'padding:12px 18px',
    'border-radius:999px',
    `background:${color}`,
    'color:#fff',
    'font:600 15px/1 system-ui,-apple-system,Segoe UI,Roboto,sans-serif',
    'text-decoration:none',
    'box-shadow:0 6px 20px rgba(0,0,0,.18)',
  ].join(';');
  const aria = label || 'Chat with us on WhatsApp';
  return (
    `<a href="${escapeAttr(opts.link)}" target="_blank" rel="noopener" aria-label="${escapeAttr(aria)}" style="${style}">` +
    ICON +
    (label ? `<span>${escapeAttr(label)}</span>` : '') +
    '</a>'
  );
}
