import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadMedia, isMetaMediaUrl } from "./meta-api";

describe("isMetaMediaUrl", () => {
  it.each([
    "https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1",
    "https://scontent.whatsapp.net/v/t61/abc",
    "https://scontent-lhr8-1.xx.fbcdn.net/v/abc",
    "https://graph.facebook.com/v21.0/123",
  ])("accepts Meta host %s", (url) => {
    expect(isMetaMediaUrl(url)).toBe(true);
  });

  it.each([
    "http://lookaside.fbsbx.com/whatsapp/abc",
    "https://evil.example/fbsbx.com",
    "https://fbsbx.com.evil.example/x",
    "https://evilfbsbx.com/x",
    "https://user:pass@lookaside.fbsbx.com/x",
    "not a url",
    "",
  ])("rejects %s", (url) => {
    expect(isMetaMediaUrl(url)).toBe(false);
  });
});

describe("downloadMedia", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("never sends the token to a non-Meta host", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    await expect(
      downloadMedia({ downloadUrl: "https://attacker.example/x", accessToken: "secret" }),
    ).rejects.toThrow(/not a Meta media host/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("downloads from a Meta host", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { "content-type": "image/jpeg" },
        }),
      ),
    );
    const out = await downloadMedia({
      downloadUrl: "https://lookaside.fbsbx.com/whatsapp/abc",
      accessToken: "secret",
    });
    expect(out.contentType).toBe("image/jpeg");
    expect(out.buffer.length).toBe(3);
  });
});
