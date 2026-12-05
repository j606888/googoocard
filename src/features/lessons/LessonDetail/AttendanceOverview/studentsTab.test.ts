import { describe, expect, it } from "vitest";
import {
  attentionItems,
  buildRosterRows,
  type AttendanceStatus,
  type CardStatus,
  type InsightPeriod,
  type RosterStudent,
} from "@/domains/attendance/rosterInsights";
import { cardChip, groupRosterRows, noCardReason, rosterSubline, todoItems } from "./studentsTab";

const NOW = new Date("2026-12-05T12:00:00.000Z");

// 每週一堂，最後一堂 12/3。
const PERIODS: InsightPeriod[] = [
  "2026-10-08",
  "2026-10-15",
  "2026-10-22",
  "2026-10-29",
  "2026-11-05",
  "2026-11-12",
  "2026-11-19",
  "2026-11-26",
  "2026-12-03",
].map((day, index) => ({ id: index + 1, startTime: `${day}T12:00:00.000Z`, attendanceTakenAt: `${day}T14:00:00.000Z` }));

const cards = (sessions: number, extra: Partial<CardStatus> = {}): CardStatus => ({
  usableSessions: sessions,
  usableCardCount: sessions > 0 ? 1 : 0,
  blockedCardCount: 0,
  otherSessions: 0,
  level: sessions === 0 ? "none" : sessions <= 1 ? "low" : "ok",
  ...extra,
});

/** pattern：每堂一個字元，1 = 有來、0 = 沒來（舊→新）。 */
const student = (id: number, name: string, pattern: string, cardStatus: CardStatus = cards(5)): RosterStudent => ({
  id,
  name,
  avatarUrl: "",
  cardStatus,
  attendances: PERIODS.map((period, index) => ({
    periodId: period.id,
    startTime: period.startTime,
    attendanceStatus: (pattern[index] === "1" ? "attended" : "absent") as AttendanceStatus,
  })),
});

describe("groupRosterRows", () => {
  it("依常來／偶爾來／一個月以上沒來分組，空的組不出現，組內最近來過的在前", () => {
    const rows = buildRosterRows(
      [
        student(1, "王敬文", "111111111"),
        student(2, "唐佩玲", "111111110"),
        student(3, "約翰", "000110100"),
        student(4, "JC", "100000000", cards(0)),
      ],
      PERIODS
    );
    const groups = groupRosterRows(rows, "grouped", NOW);
    expect(groups.map((g) => [g.title, g.rows.map((r) => r.student.name)])).toEqual([
      ["常來", ["王敬文", "唐佩玲"]],
      ["偶爾來", ["約翰"]],
      ["一個月以上沒來", ["JC"]],
    ]);
  });

  it("選了其他排序就不分組", () => {
    const rows = buildRosterRows([student(1, "B", "111111111"), student(2, "A", "000000001")], PERIODS);
    const groups = groupRosterRows(rows, "name", NOW);
    expect(groups).toHaveLength(1);
    expect(groups[0].title).toBeNull();
    expect(groups[0].rows.map((r) => r.student.name)).toEqual(["A", "B"]);
  });
});

describe("card chip & subline", () => {
  it("剩 1 堂才是琥珀，沒卡是灰的，整期寫整期", () => {
    expect(cardChip(cards(6))).toEqual({ label: "剩 6 堂", tone: "ok" });
    expect(cardChip(cards(2))).toEqual({ label: "剩 2 堂", tone: "ok" });
    expect(cardChip(cards(1))).toEqual({ label: "剩 1 堂", tone: "low" });
    expect(cardChip(cards(0))).toEqual({ label: "沒卡", tone: "none" });
    expect(cardChip(cards(0, { blockedCardCount: 1 })).label).toBe("資格不符");
    expect(cardChip(cards(0, { level: "ok", term: true }))).toEqual({ label: "整期", tone: "term" });
  });

  it("沒卡時第二行補一句原因；整期不用卡", () => {
    const [row] = buildRosterRows([student(1, "JC", "100000000", cards(0))], PERIODS);
    expect(rosterSubline(row)).toBe("上次 10/8 · 卡用完了");
    expect(noCardReason(cards(0, { otherSessions: 3 }))).toBe("手上的卡這門課不能用");
    expect(noCardReason(cards(0, { level: "ok", term: true }))).toBeNull();
    const [never] = buildRosterRows([student(2, "新", "000000000")], PERIODS);
    expect(rosterSubline(never)).toBe("還沒來過");
  });
});

describe("todoItems", () => {
  it("只留最近還有來、沒卡或快用完的人，以及整期連續沒來的人", () => {
    const students = [
      student(1, "Winnie", "111111111", cards(0)),
      student(2, "JC", "100000000", cards(0)), // 很久沒來，卡沒了也不用處理
      student(3, "Irene", "111111111", cards(1)),
      student(4, "Anna", "111111100"), // 用卡的人沒來：不是要處理的事
      student(5, "整期生", "111111100", cards(0, { level: "ok", term: true })),
      student(6, "資格", "111111111", cards(0, { blockedCardCount: 1 })),
    ];
    const todos = todoItems(attentionItems(students), NOW);
    expect(todos.map((t) => [t.item.student.name, t.text, t.action])).toEqual([
      ["資格", "複習卡還沒有這個舞種的資格", "open"],
      ["Winnie", "卡用完了，上次 12/3 有來", "buy"],
      ["整期生", "報了整期，連續 2 堂沒來", "open"],
      ["Irene", "卡只剩 1 堂，最近還有來", "buy"],
    ]);
  });
});
