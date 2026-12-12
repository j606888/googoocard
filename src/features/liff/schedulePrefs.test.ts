import { describe, expect, it } from "vitest";
import { parseSchedulePrefs } from "./schedulePrefs";

describe("parseSchedulePrefs", () => {
  it("defaults to no filters", () => {
    expect(parseSchedulePrefs(null)).toEqual({ classrooms: {} });
    expect(parseSchedulePrefs("{broken")).toEqual({ classrooms: {} });
    expect(parseSchedulePrefs('"x"')).toEqual({ classrooms: {} });
  });

  it("round-trips a saved choice and drops malformed fields", () => {
    const saved = { classrooms: { 3: { style: { id: 7, name: "Zouk" }, locationId: null, mine: true } } };
    expect(parseSchedulePrefs(JSON.stringify(saved))).toEqual(saved);
    expect(parseSchedulePrefs(JSON.stringify({ view: "list", classrooms: { 3: { style: 7, locationId: "a" }, 4: null } }))).toEqual({
      classrooms: { 3: { style: null, locationId: null, mine: false } },
    });
  });
});
