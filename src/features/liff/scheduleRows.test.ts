import { describe, expect, it } from "vitest";
import type { ScheduleEventPayload } from "@/lib/scheduleEvents";
import { cellTags, rowsByDay, type SchedulePeriod } from "./scheduleRows";

const ZOUK = 7;
const HUSTLE = 8;
const ALL = { styleId: null, locationId: null, mine: false };

let id = 0;
const period = (date: string, start: string, end: string, over: Partial<SchedulePeriod> = {}): SchedulePeriod => ({
  id: ++id,
  lessonId: 1,
  startTime: new Date(`${date}T${start}:00+08:00`).toISOString(),
  endTime: new Date(`${date}T${end}:00+08:00`).toISOString(),
  lessonName: "Zouk初階班",
  danceStyleId: ZOUK,
  levelLabel: "初階",
  teacherNames: [],
  location: null,
  plan: null,
  ...over,
});
const event = (kind: ScheduleEventPayload["kind"], startDate: string, over: Partial<ScheduleEventPayload> = {}): ScheduleEventPayload => ({
  id: ++id,
  kind,
  title: null,
  startDate,
  endDate: startDate,
  startTime: null,
  endTime: null,
  danceStyleId: ZOUK,
  locationId: null,
  note: null,
  url: null,
  ...over,
});
const source = (periods: SchedulePeriod[], events: ScheduleEventPayload[] = [], myLessonIds: number[] = []) => ({
  periods,
  events,
  myLessonIds,
  styleNames: new Map([[ZOUK, "Zouk"], [HUSTLE, "Hustle"]]),
});

describe("rowsByDay", () => {
  it("merges lessons and events by time, all-day first", () => {
    const rows = rowsByDay(
      source(
        [period("2026-12-25", "20:45", "21:45", { lessonName: "Zouk中階班" }), period("2026-12-25", "19:30", "20:30")],
        [event("practice", "2026-12-25", { startTime: "22:00", endTime: "23:00" }), event("notice", "2026-12-25", { title: "照常上課" })]
      ),
      ALL
    ).get("2026-12-25")!;
    expect(rows.map((r) => [r.time, r.title])).toEqual([
      ["全天", "照常上課"],
      ["19:30–20:30", "Zouk初階班"],
      ["20:45–21:45", "Zouk中階班"],
      ["22:00–23:00", "練習"],
    ]);
  });

  it("filters by style and 我的課 — events stay under 我的課", () => {
    const s = source(
      [period("2026-12-25", "19:30", "20:30"), period("2026-12-25", "20:45", "21:45", { lessonId: 2 })],
      [event("closed", "2026-12-24", { danceStyleId: HUSTLE }), event("party", "2026-12-25", { startTime: "22:00" })],
      [1]
    );
    const mine = rowsByDay(s, { ...ALL, styleId: ZOUK, mine: true });
    expect([...mine.keys()]).toEqual(["2026-12-25"]);
    expect(mine.get("2026-12-25")!.map((r) => [r.kind, r.mine])).toEqual([["lesson", true], ["party", false]]);
  });

  it("repeats a multi-day event on each day and says until when", () => {
    const rows = rowsByDay(source([], [event("event", "2027-01-23", { endDate: "2027-01-24", title: "ZOUK ATOMS" })]), ALL);
    expect([...rows].map(([key, [r]]) => [key, r.time])).toEqual([
      ["2027-01-23", "到 1/24"],
      ["2027-01-24", "到 1/24"],
    ]);
  });

  it("names the style on an untitled 體驗課 and 停課", () => {
    const rows = rowsByDay(
      source([], [event("trial", "2026-12-24", { startTime: "19:30" }), event("closed", "2026-12-31", { danceStyleId: HUSTLE })]),
      ALL
    );
    expect([...rows.values()].map(([r]) => r.title)).toEqual(["Zouk 體驗課", "Hustle 停課"]);
  });
});

describe("cellTags", () => {
  const words = (periods: SchedulePeriod[], events: ScheduleEventPayload[]) =>
    cellTags(rowsByDay(source(periods, events), ALL).get("2026-12-25")!).map((t) => t.word);

  it("one tag per style for lessons, and no 練習 on a lesson day", () => {
    const practice = event("practice", "2026-12-25", { startTime: "22:00" });
    expect(words([period("2026-12-25", "19:30", "20:30"), period("2026-12-25", "20:45", "21:45")], [practice])).toEqual([null]);
    expect(words([], [event("trial", "2026-12-25", { startTime: "19:30" }), practice])).toEqual(["體驗", "練習"]);
  });
});
