/**
 * The `chat-media` bucket holds customer attachments (photos, PDFs,
 * voice notes). It is PRIVATE (migration 062): nobody can open a file
 * just by knowing its address.
 *
 * Rows keep the address Supabase calls the "public URL"
 * (`<supabase>/storage/v1/object/public/chat-media/<path>`) purely as a
 * stable identifier — older rows already hold it, and it carries the
 * object path. Before the address is used it is turned into something
 * that works for a private bucket:
 *
 *   - in the browser, `toViewableMediaUrl` points it at our signed-in
 *     route `/api/storage/chat-media/<path>`, which checks membership
 *     and redirects to a short-lived signed link;
 *   - on the server, `toMetaFetchableUrl` (sign-chat-media.ts) swaps it
 *     for a signed link Meta can download when a message is sent.
 *
 * Pure and isomorphic, so both sides share one parser.
 */

export const CHAT_MEDIA_BUCKET_ID = "chat-media";

/** Route that serves a chat-media object to a signed-in member. */
export const CHAT_MEDIA_VIEW_PREFIX = "/api/storage/chat-media/";

const PUBLIC_MARKER = `/storage/v1/object/public/${CHAT_MEDIA_BUCKET_ID}/`;

function supabaseOrigin(): string | null {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

/**
 * The object path (`account-<id>/...`) behind a chat-media bucket URL,
 * or null when `url` is anything else (inbound proxy URLs, flow media,
 * a third-party link typed into a template).
 */
export function chatMediaPath(url: string | null | undefined): string | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const origin = supabaseOrigin();
  if (origin && parsed.origin !== origin) return null;
  const at = parsed.pathname.indexOf(PUBLIC_MARKER);
  if (at === -1) return null;
  const rest = parsed.pathname.slice(at + PUBLIC_MARKER.length);
  if (!rest) return null;
  let path: string;
  try {
    path = decodeURIComponent(rest);
  } catch {
    return null;
  }
  return isSafeObjectPath(path) ? path : null;
}

/**
 * Object paths always start `account-<uuid>/` (see buildMediaPath) and
 * never climb directories. Anything else is refused.
 */
export function isSafeObjectPath(path: string): boolean {
  if (!/^account-[0-9a-f-]{36}\//i.test(path)) return false;
  return !path.split("/").some((seg) => seg === "" || seg === "." || seg === "..");
}

/**
 * Browser-facing address for a stored media URL. Chat-media bucket URLs
 * go through the signed-in route; everything else is returned as is.
 */
export function toViewableMediaUrl<T extends string | null | undefined>(url: T): T {
  const path = chatMediaPath(url);
  if (!path) return url;
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  return `${CHAT_MEDIA_VIEW_PREFIX}${encoded}` as T;
}
