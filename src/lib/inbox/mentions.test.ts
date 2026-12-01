import { describe, expect, it } from "vitest";
import { activeMentionQuery, filterMentionables, resolveMentions, splitMentions } from "./mentions";

const team = [
  { user_id: "u1", full_name: "Asha Rao" },
  { user_id: "u2", full_name: "Ben" },
  { user_id: "u3", full_name: null },
];

describe("activeMentionQuery", () => {
  it("finds the @query at the caret", () => {
    expect(activeMentionQuery("hi @as", 6)).toEqual({ start: 3, query: "as" });
    expect(activeMentionQuery("@", 1)).toEqual({ start: 0, query: "" });
  });
  it("ignores emails and finished lines", () => {
    expect(activeMentionQuery("mail me@x", 9)).toBeNull();
    expect(activeMentionQuery("@ben\nnext", 9)).toBeNull();
    expect(activeMentionQuery("no mention", 10)).toBeNull();
  });
});

describe("filterMentionables", () => {
  it("matches names and skips unnamed teammates", () => {
    expect(filterMentionables(team, "as").map((m) => m.user_id)).toEqual(["u1"]);
    expect(filterMentionables(team, "").map((m) => m.user_id)).toEqual(["u1", "u2"]);
  });
});

describe("resolveMentions", () => {
  it("keeps only names still present in the text", () => {
    expect(resolveMentions("@Asha Rao please call, cc @ben", team).sort()).toEqual(["u1", "u2"]);
    expect(resolveMentions("Asha Rao without the at", team)).toEqual([]);
  });
});

describe("splitMentions", () => {
  it("marks the mentioned parts", () => {
    expect(splitMentions("Hi @Asha Rao, see this", ["Asha Rao", "Ben"])).toEqual([
      { text: "Hi ", mention: false },
      { text: "@Asha Rao", mention: true },
      { text: ", see this", mention: false },
    ]);
    expect(splitMentions("plain", [])).toEqual([{ text: "plain", mention: false }]);
  });
});
