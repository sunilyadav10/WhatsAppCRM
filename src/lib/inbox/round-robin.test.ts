import { describe, expect, it } from "vitest";
import { pickRoundRobinAssignee, type AssigneeCandidate } from "./round-robin";

const NOW = Date.parse("2026-11-29T12:00:00Z");
const fresh = new Date(NOW - 10_000).toISOString();
const stale = new Date(NOW - 10 * 60_000).toISOString();

const c = (over: Partial<AssigneeCandidate> & { userId: string }): AssigneeCandidate => ({
  role: "agent",
  openConversations: 0,
  ...over,
});

describe("pickRoundRobinAssignee", () => {
  it("returns null when nobody can reply", () => {
    expect(pickRoundRobinAssignee([c({ userId: "v", role: "viewer" })], NOW)).toBeNull();
    expect(pickRoundRobinAssignee([], NOW)).toBeNull();
  });

  it("prefers people who are online", () => {
    const pick = pickRoundRobinAssignee(
      [
        c({ userId: "a", presence: "online", lastSeenAt: stale, openConversations: 0 }),
        c({ userId: "b", presence: "online", lastSeenAt: fresh, openConversations: 5 }),
      ],
      NOW,
    );
    expect(pick).toBe("b");
  });

  it("gives the conversation to whoever has the fewest open", () => {
    const pick = pickRoundRobinAssignee(
      [
        c({ userId: "a", openConversations: 3 }),
        c({ userId: "b", openConversations: 1 }),
        c({ userId: "c", openConversations: 2 }),
      ],
      NOW,
    );
    expect(pick).toBe("b");
  });

  it("rotates: after an assignment the next one goes to someone else", () => {
    const team = [c({ userId: "a" }), c({ userId: "b" }), c({ userId: "c" })];
    const picks: string[] = [];
    for (let i = 0; i < 6; i++) {
      const id = pickRoundRobinAssignee(team, NOW)!;
      picks.push(id);
      team.find((m) => m.userId === id)!.openConversations++;
    }
    expect(picks).toEqual(["a", "b", "c", "a", "b", "c"]);
  });

  it("breaks ties by longest wait since last assignment", () => {
    const pick = pickRoundRobinAssignee(
      [
        c({ userId: "a", lastAssignedAt: "2026-11-29T11:00:00Z" }),
        c({ userId: "b", lastAssignedAt: "2026-11-29T09:00:00Z" }),
      ],
      NOW,
    );
    expect(pick).toBe("b");
  });

  it("never picks a viewer, even when they are the only one online", () => {
    const pick = pickRoundRobinAssignee(
      [
        c({ userId: "viewer", role: "viewer", presence: "online", lastSeenAt: fresh }),
        c({ userId: "agent" }),
      ],
      NOW,
    );
    expect(pick).toBe("agent");
  });

  it("only picks from the pool when one is given", () => {
    const pick = pickRoundRobinAssignee(
      [c({ userId: "a", openConversations: 0 }), c({ userId: "b", openConversations: 3 })],
      NOW,
      { pool: ["b"] },
    );
    expect(pick).toBe("b");
  });

  it("treats an empty pool as everyone", () => {
    expect(pickRoundRobinAssignee([c({ userId: "a" })], NOW, { pool: [] })).toBe("a");
  });

  it("returns null in online-only mode when nobody is online", () => {
    const away = [c({ userId: "a", presence: "online", lastSeenAt: stale })];
    expect(pickRoundRobinAssignee(away, NOW, { onlineOnly: true })).toBeNull();
    expect(pickRoundRobinAssignee(away, NOW)).toBe("a");
  });
});
