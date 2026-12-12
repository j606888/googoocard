import { describe, it, expect } from "vitest";
import {
  closedCoversPeriod,
  eventDateKeys,
  eventMatchesFilter,
  eventTimeLabel,
  eventTitle,
} from "./scheduleEvents";

describe("scheduleEvents", () => {
  it("eventTitle: own title wins; else the kind's label, a styled 停課 names its style", () => {
    expect(eventTitle({ kind: "event", title: "ZOUK ATOMS" })).toBe("ZOUK ATOMS");
    expect(eventTitle({ kind: "practice", title: null })).toBe("練習");
    expect(eventTitle({ kind: "closed", title: null }, "Zouk")).toBe("Zouk 停課");
    expect(eventTitle({ kind: "party", title: null }, "Zouk")).toBe("Party");
  });

  it("eventTimeLabel", () => {
    expect(eventTimeLabel({ startTime: "19:30", endTime: "20:30" })).toBe("19:30–20:30");
    expect(eventTimeLabel({ startTime: "19:30", endTime: null })).toBe("19:30");
    expect(eventTimeLabel({ startTime: null, endTime: null })).toBeNull();
  });

  it("eventDateKeys spans months inclusively", () => {
    expect(eventDateKeys({ startDate: "2026-12-31", endDate: "2027-01-02" })).toEqual([
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
    ]);
  });

  it("eventMatchesFilter: an event without a style／location shows under every filter", () => {
    const anyStyle = { danceStyleId: null, locationId: null };
    const zouk = { danceStyleId: 1, locationId: null };
    expect(eventMatchesFilter(anyStyle, { danceStyleId: 2 })).toBe(true);
    expect(eventMatchesFilter(zouk, { danceStyleId: 1 })).toBe(true);
    expect(eventMatchesFilter(zouk, { danceStyleId: 2 })).toBe(false);
    expect(eventMatchesFilter({ danceStyleId: null, locationId: 5 }, { locationId: 6 })).toBe(false);
  });

  it("closedCoversPeriod matches day, style and location", () => {
    const closed = { kind: "closed" as const, startDate: "2027-01-15", endDate: "2027-01-15", danceStyleId: 1, locationId: null };
    expect(closedCoversPeriod(closed, { dateKey: "2027-01-15", danceStyleId: 1, locationId: 3 })).toBe(true);
    expect(closedCoversPeriod(closed, { dateKey: "2027-01-15", danceStyleId: 2, locationId: 3 })).toBe(false);
    expect(closedCoversPeriod(closed, { dateKey: "2027-01-16", danceStyleId: 1, locationId: 3 })).toBe(false);
    expect(closedCoversPeriod({ ...closed, kind: "party" }, { dateKey: "2027-01-15", danceStyleId: 1, locationId: 3 })).toBe(false);
  });
});
