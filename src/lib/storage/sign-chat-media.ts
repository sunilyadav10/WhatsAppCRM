import { CHAT_MEDIA_BUCKET_ID, chatMediaPath } from "./chat-media-url";

/**
 * Server-only: turn a stored chat-media URL into a signed link Meta can
 * download at send time. Non chat-media URLs pass through untouched, and
 * so do files that belong to a different account.
 *
 * Uses the service role over Storage's REST API, because sends run from
 * webhooks, crons and broadcasts where no user session exists.
 *
 * Links are cached per object for a while so a broadcast to thousands of
 * recipients signs the header image once, not once per recipient.
 */

/** How long a signed link stays valid. Meta downloads at send time. */
export const META_SIGNED_URL_TTL_SECONDS = 60 * 60;

/** Reuse a cached link only while it has comfortably more life left. */
const REUSE_FOR_MS = 30 * 60 * 1000;

const cache = new Map<string, { url: string; until: number }>();

export async function toMetaFetchableUrl(
  url: string,
  accountId: string | undefined,
  fetchImpl: typeof fetch = fetch,
  now: () => number = Date.now,
): Promise<string> {
  const path = chatMediaPath(url);
  if (!path) return url;
  // The service role can read every account's files, so only sign a
  // file that sits in the sending account's own folder. Anything else
  // goes out unsigned, which Meta cannot open: a member can never use a
  // send to pull another account's attachment.
  if (!accountId || !path.startsWith(`account-${accountId}/`)) return url;

  const hit = cache.get(path);
  if (hit && hit.until > now()) return hit.url;

  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) {
    throw new Error("Cannot sign media link: Supabase service settings are missing");
  }

  const encoded = path.split("/").map(encodeURIComponent).join("/");
  const res = await fetchImpl(
    `${base}/storage/v1/object/sign/${CHAT_MEDIA_BUCKET_ID}/${encoded}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        apikey: key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ expiresIn: META_SIGNED_URL_TTL_SECONDS }),
    },
  );
  if (!res.ok) {
    throw new Error(`Cannot sign media link (${res.status})`);
  }
  const data = (await res.json().catch(() => null)) as { signedURL?: string } | null;
  if (!data?.signedURL) throw new Error("Cannot sign media link: empty response");

  const signed = `${base}/storage/v1${data.signedURL.startsWith("/") ? "" : "/"}${data.signedURL}`;
  cache.set(path, { url: signed, until: now() + REUSE_FOR_MS });
  if (cache.size > 500) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return signed;
}

/** Test seam. */
export function __resetSignedMediaCache(): void {
  cache.clear();
}
