import { describe, it, expect } from "vitest";
import { behalfByCollector, byLocation, cardGroups, cardsToCsv, flaggedStudents, lessonsToCsv, monthWeeks, otherShares, payRows, weekRows } from "./incomeInsights";
import type { IncomeCard, IncomeLesson, IncomeStudent } from "./types";

const card = (overrides: Partial<IncomeCard>): IncomeCard => ({
  id: 1,
  date: "2026-12-20",
  studentId: 1,
  studentName: "小龍",
  cardName: "進階6堂",
  serial: "#A0425",
  finalPrice: 2000,
  isPaid: true,
  receiverId: 1,
  receiver: "丁丁",
  handedTo: null,
  location: { id: 1, name: "台南" },
  onBehalf: false,
  ...overrides,
});
const student = (overrides: Partial<IncomeStudent>): IncomeStudent => ({
  studentId: 1,
  name: "Yoyo",
  kind: "card",
  amount: 1000,
  present: true,
  flag: null,
  ...overrides,
});
const lesson = (overrides: Partial<IncomeLesson>): IncomeLesson => ({
  periodId: 1,
  lessonId: 1,
  lessonName: "Bachata Lv2",
  danceStyle: { id: 1, name: "Bachata", color: "green", abbreviation: null, hasLevels: true } as IncomeLesson["danceStyle"],
  location: { id: 1, name: "台南" },
  date: "2026-12-15",
  time: "19:30",
  taken: true,
  attendeeCount: 1,
  revenue: 2240,
  students: [],
  split: {
    income: 2240,
    lines: [
      { label: "丁丁", teacherId: 18, amount: 746, formula: "x" },
      { label: "Charlene", teacherId: 19, amount: 746, formula: "x" },
      { label: "場地費", teacherId: null, amount: 500, formula: "固定" },
    ],
    remainder: { label: "台南水庫", amount: 248 },
  },
  ...overrides,
});

describe("payRows", () => {
  it("adds up each teacher across the day, myself last", () => {
    const second = lesson({ periodId: 2, split: { income: 0, lines: [{ label: "Charlene", teacherId: 19, amount: 675, formula: "y" }], remainder: { label: "台南水庫", amount: 177 } } });
    const rows = payRows([lesson({}), second, lesson({ periodId: 3, split: null })], 18);
    expect(rows.map((r) => [r.name, r.amount, r.lessons.length])).toEqual([["Charlene", 1421, 2], ["丁丁", 746, 1]]);
    expect(otherShares([lesson({}), second])).toEqual({
      costs: [{ label: "場地費", amount: 500 }],
      kept: [{ label: "台南水庫", amount: 425 }],
    });
  });

  it("merges two steps for the same person in one lesson", () => {
    const l = lesson({ split: { income: 0, lines: [{ label: "A", teacherId: 1, amount: 100, formula: "x" }, { label: "A", teacherId: 1, amount: 50, formula: "y" }], remainder: { label: "水庫", amount: 0 } } });
    expect(payRows([l], null)[0].lessons).toEqual([{ lesson: l, amount: 150, formulas: ["x", "y"] }]);
  });
});

it("flaggedStudents merges one student's two lessons", () => {
  const l = lesson({ students: [student({ flag: "Sean 收" }), student({ studentId: 2 })] });
  expect(flaggedStudents([l, l])).toEqual([{ name: "Yoyo", flag: "Sean 收", amount: 2000 }]);
});

it("byLocation follows the location order, no location last", () => {
  const items = [lesson({ location: null }), lesson({ location: { id: 2, name: "高雄" } }), lesson({})];
  expect(byLocation(items, (id) => (id ? [1, 2].indexOf(id) : 9)).map((g) => g.location?.name)).toEqual(["台南", "高雄", undefined]);
});

it("behalfByCollector groups only cards not handed over yet", () => {
  const cards = [
    card({ onBehalf: true, receiverId: 7, receiver: "暘", finalPrice: 400 }),
    card({ onBehalf: true, receiverId: 8, receiver: "Serena" }),
    card({ onBehalf: true, receiverId: 8, receiver: "Serena" }),
    card({}),
  ];
  expect(behalfByCollector(cards).map((g) => [g.name, g.cards.length])).toEqual([["Serena", 2], ["暘", 1]]);
});

describe("cardGroups", () => {
  const cards = [
    card({ isPaid: false }),
    card({ onBehalf: true, location: { id: 2, name: "高雄" }, receiver: "Serena" }),
    card({ location: { id: 2, name: "高雄" }, receiver: "Sean" }),
    card({}),
  ];
  it("splits by who holds the money", () => {
    const groups = cardGroups(cards, [{ locationId: 1, name: "丁丁" }, { locationId: 2, name: "Sean" }]);
    expect(groups.map((g) => [g.label, g.locationId, g.solid])).toEqual([
      ["丁丁 收", 1, true],
      ["Sean 收", 2, true],
      ["別人代收", 2, false],
      ["還沒收款", null, false],
    ]);
  });
  it("is one group when no location has a keeper", () => {
    expect(cardGroups([card({}), card({})], []).map((g) => [g.label, g.amount])).toEqual([["已收", 4000]]);
  });
});

it("cardsToCsv quotes commas and marks unpaid", () => {
  const csv = cardsToCsv([card({ studentName: "A,B", isPaid: false, receiver: null })]);
  expect(csv.startsWith("\uFEFF日期,學生")).toBe(true);
  expect(csv).toContain('2026-12-20,"A,B",進階6堂,2000,未付款,,台南,');
});

it("csv: 名字開頭是 = 的不會被 Excel 當公式", () => {
  expect(cardsToCsv([card({ studentName: "=1+1" })])).toContain(",'=1+1,");
});

it("lessonsToCsv: 一堂一列，分潤寫在同一格；沒設分潤是空的", () => {
  const rows = lessonsToCsv([lesson({}), lesson({ split: null, location: null })]).split("\n");
  expect(rows[1]).toBe("2026-12-15,19:30,Bachata Lv2,台南,1,2240,丁丁 746、Charlene 746、場地費 500、台南水庫 248");
  expect(rows[2]).toBe("2026-12-15,19:30,Bachata Lv2,,1,2240,");
});

describe("weekRows", () => {
  const weeks = monthWeeks("2026-12");
  it("starts weeks on Sunday and stays inside the month", () => {
    expect(weeks.map((w) => w.label)).toEqual(["12/1–5", "12/6–12", "12/13–19", "12/20–26", "12/27–31"]);
  });
  it("switches rows by dimension", () => {
    const lessons = [lesson({}), lesson({ lessonId: 2, lessonName: "Salsa", date: "2026-12-20", revenue: 0, split: null })];
    expect(weekRows(lessons, weeks, "lesson").map((r) => [r.label, r.cells])).toEqual([
      ["Bachata Lv2", [null, null, 2240, null, null]],
      ["Salsa", [null, null, null, 0, null]],
    ]);
    expect(weekRows(lessons, weeks, "weekday").map((r) => r.label)).toEqual(["週二", "週日"]);
    expect(weekRows(lessons, weeks, "split").reduce((sum, r) => sum + r.total, 0)).toBe(2240);
  });
});
