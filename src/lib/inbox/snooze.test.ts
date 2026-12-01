import { describe, expect, it } from "vitest";
import { isSnoozed, parseCustomSnooze, snoozeUntil } from "./snooze";

describe("isSnoozed", () => {
  const now = Date.parse("2026-12-01T10:00:00Z");
  it("is true only while the time is in the future", () => {
    expect(isSnoozed({ snoozed_until: "2026-12-01T11:00:00Z" }, now)).toBe(true);
    expect(isSnoozed({ snoozed_until: "2026-12-01T09:00:00Z" }, now)).toBe(false);
    expect(isSnoozed({ snoozed_until: null }, now)).toBe(false);
    expect(isSnoozed({ snoozed_until: "nonsense" }, now)).toBe(false);
  });
});

describe("snoozeUntil", () => {
  // Wednesday 2 December 2026, 15:30 local time.
  const from = new Date(2026, 11, 2, 15, 30, 0);
  it("adds hours for the short presets", () => {
    expect(snoozeUntil("1h", from).getTime() - from.getTime()).toBe(3_600_000);
    expect(snoozeUntil("3h", from).getTime() - from.getTime()).toBe(3 * 3_600_000);
  });
  it("lands at 9:00 tomorrow", () => {
    const d = snoozeUntil("tomorrow", from);
    expect([d.getDate(), d.getHours(), d.getMinutes()]).toEqual([3, 9, 0]);
  });
  it("lands at 9:00 next Monday", () => {
    const d = snoozeUntil("nextWeek", from);
    expect(d.getDay()).toBe(1);
    expect([d.getDate(), d.getHours()]).toEqual([7, 9]);
  });
  it("goes a full week ahead when today is Monday", () => {
    const monday = new Date(2026, 11, 7, 8, 0, 0);
    expect(snoozeUntil("nextWeek", monday).getDate()).toBe(14);
  });
});

describe("parseCustomSnooze", () => {
  const now = new Date(2026, 11, 2, 15, 30, 0).getTime();
  it("accepts a future time and rejects the past or empty", () => {
    expect(parseCustomSnooze("2026-12-03T09:00", now)).not.toBeNull();
    expect(parseCustomSnooze("2026-12-01T09:00", now)).toBeNull();
    expect(parseCustomSnooze("", now)).toBeNull();
  });
});
