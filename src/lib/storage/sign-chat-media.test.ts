import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __resetSignedMediaCache, toMetaFetchableUrl } from "./sign-chat-media";

const ACC = "11111111-2222-3333-4444-555555555555";
const OTHER = "99999999-2222-3333-4444-555555555555";
const BASE = "https://proj.supabase.co";
const pub = (acc: string, f = "a.jpg") =>
  `${BASE}/storage/v1/object/public/chat-media/account-${acc}/${f}`;

function signer() {
  return vi.fn(async (url: string) => {
    void url;
    return new Response(
      JSON.stringify({ signedURL: `/object/sign/chat-media/account-${ACC}/a.jpg?token=t` }),
      { status: 200 },
    );
  });
}

describe("toMetaFetchableUrl", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", BASE);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    __resetSignedMediaCache();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("signs the sending account's own file", async () => {
    const f = signer();
    const out = await toMetaFetchableUrl(pub(ACC), ACC, f as unknown as typeof fetch);
    expect(out).toBe(`${BASE}/storage/v1/object/sign/chat-media/account-${ACC}/a.jpg?token=t`);
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0][0]).toBe(`${BASE}/storage/v1/object/sign/chat-media/account-${ACC}/a.jpg`);
  });

  it("never signs another account's file", async () => {
    const f = signer();
    const url = pub(OTHER);
    expect(await toMetaFetchableUrl(url, ACC, f as unknown as typeof fetch)).toBe(url);
    expect(await toMetaFetchableUrl(url, undefined, f as unknown as typeof fetch)).toBe(url);
    expect(f).not.toHaveBeenCalled();
  });

  it("passes non chat-media links through", async () => {
    const f = signer();
    const url = "https://cdn.example.com/banner.png";
    expect(await toMetaFetchableUrl(url, ACC, f as unknown as typeof fetch)).toBe(url);
    expect(f).not.toHaveBeenCalled();
  });

  it("reuses a fresh signed link, then signs again once it ages", async () => {
    const f = signer();
    let now = 1_000_000;
    const clock = () => now;
    await toMetaFetchableUrl(pub(ACC), ACC, f as unknown as typeof fetch, clock);
    await toMetaFetchableUrl(pub(ACC), ACC, f as unknown as typeof fetch, clock);
    expect(f).toHaveBeenCalledTimes(1);
    now += 31 * 60 * 1000;
    await toMetaFetchableUrl(pub(ACC), ACC, f as unknown as typeof fetch, clock);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("throws when signing fails", async () => {
    const f = vi.fn(async () => new Response("no", { status: 400 }));
    await expect(
      toMetaFetchableUrl(pub(ACC), ACC, f as unknown as typeof fetch),
    ).rejects.toThrow(/Cannot sign media link/);
  });
});
