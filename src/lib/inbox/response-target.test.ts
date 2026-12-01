import { describe, expect, it } from "vitest";
import { formatWait, isOverdue, waitInfo } from "./response-target";

const NOW = Date.parse("2026-12-01T12:00:00Z");
const ago = (m: number) => new Date(NOW - m * 60_000).toISOString();

describe("waitInfo", () => {
  it("is null when nobody is waiting", () => {
    expect(waitInfo({ status: "open", last_inbound_at: ago(10), last_reply_at: ago(5) }, 5, NOW)).toBeNull();
    expect(waitInfo({ status: "closed", last_inbound_at: ago(10), last_reply_at: null }, 5, NOW)).toBeNull();
    expect(waitInfo({ status: "open", last_inbound_at: null, last_reply_at: null }, 5, NOW)).toBeNull();
  });
  it("grades the wait against the target", () => {
    expect(waitInfo({ status: "open", last_inbound_at: ago(2), last_reply_at: null }, 10, NOW)).toEqual({ minutes: 2, state: "ok" });
    expect(waitInfo({ status: "open", last_inbound_at: ago(8), last_reply_at: null }, 10, NOW)?.state).toBe("soon");
    expect(waitInfo({ status: "open", last_inbound_at: ago(10), last_reply_at: ago(30) }, 10, NOW)?.state).toBe("overdue");
  });
  it("isOverdue follows the same rule", () => {
    expect(isOverdue({ status: "pending", last_inbound_at: ago(61), last_reply_at: null }, 60, NOW)).toBe(true);
    expect(isOverdue({ status: "pending", last_inbound_at: ago(59), last_reply_at: null }, 60, NOW)).toBe(false);
  });
});

describe("formatWait", () => {
  it("uses minutes, hours, then days", () => {
    expect(formatWait(45)).toBe("45m");
    expect(formatWait(150)).toBe("2h");
    expect(formatWait(3000)).toBe("2d");
  });
});
