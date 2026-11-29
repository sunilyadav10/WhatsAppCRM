import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chatMediaPath, isSafeObjectPath, toViewableMediaUrl } from "./chat-media-url";

const ACC = "11111111-2222-3333-4444-555555555555";
const BASE = "https://proj.supabase.co";
const pub = (p: string) => `${BASE}/storage/v1/object/public/chat-media/${p}`;

describe("chat-media URLs", () => {
  beforeEach(() => vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", BASE));
  afterEach(() => vi.unstubAllEnvs());

  it("extracts the object path from a bucket URL", () => {
    expect(chatMediaPath(pub(`account-${ACC}/1700-photo.jpg`))).toBe(`account-${ACC}/1700-photo.jpg`);
    expect(chatMediaPath(pub(`account-${ACC}/inbound/a%20b.pdf`))).toBe(`account-${ACC}/inbound/a b.pdf`);
  });

  it("ignores other URLs", () => {
    expect(chatMediaPath("/api/whatsapp/media/123")).toBeNull();
    expect(chatMediaPath(`${BASE}/storage/v1/object/public/flow-media/account-${ACC}/x.jpg`)).toBeNull();
    expect(chatMediaPath(`https://evil.example/storage/v1/object/public/chat-media/account-${ACC}/x.jpg`)).toBeNull();
    expect(chatMediaPath(pub("../secret"))).toBeNull();
    expect(chatMediaPath(pub(`account-${ACC}/../account-x/y.jpg`))).toBeNull();
    expect(chatMediaPath(undefined)).toBeNull();
  });

  it("validates object paths", () => {
    expect(isSafeObjectPath(`account-${ACC}/a.jpg`)).toBe(true);
    expect(isSafeObjectPath(`account-${ACC}//a.jpg`)).toBe(false);
    expect(isSafeObjectPath("account-abc/a.jpg")).toBe(false);
    expect(isSafeObjectPath(`account-${ACC}/../a.jpg`)).toBe(false);
  });

  it("rewrites bucket URLs to the signed-in route and leaves others alone", () => {
    expect(toViewableMediaUrl(pub(`account-${ACC}/a b.jpg`))).toBe(
      `/api/storage/chat-media/account-${ACC}/a%20b.jpg`,
    );
    expect(toViewableMediaUrl("/api/whatsapp/media/9")).toBe("/api/whatsapp/media/9");
    expect(toViewableMediaUrl(undefined)).toBeUndefined();
  });
});
