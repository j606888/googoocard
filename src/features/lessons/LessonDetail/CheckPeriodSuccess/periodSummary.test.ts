import { describe, it, expect } from "vitest";
import { renewalCandidates } from "./periodSummary";

describe("renewalCandidates", () => {
  const record = (studentId: number, extra: object) => ({
    studentId,
    studentName: `S${studentId}`,
    studentAvatarUrl: "/a.png",
    ...extra,
  });
  const records = [
    record(1, { cardName: "進階6堂", remainingSessions: 0 }),
    record(2, { cardName: "進階6堂", remainingSessions: 3 }),
    record(3, { cardName: null, remainingSessions: 0 }),
    record(4, { dropIn: { id: 1 } }),
  ];

  it("lists who just used up a card", () => {
    expect(renewalCandidates(records, true)).toEqual([
      { studentId: 1, studentName: "S1", studentAvatarUrl: "/a.png", cardName: "進階6堂" },
    ]);
  });

  it("says nothing on an older period — the remaining count is today's, not that day's", () => {
    expect(renewalCandidates(records, false)).toEqual([]);
  });
});
