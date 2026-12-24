import type { IncomeCard, IncomeLesson } from "./types";

/** 收入頁的純推導：付給誰多少、課卡是誰收的、每週表、CSV。資料都已經在前端，不另外打 API。 */

export const sumBy = <T>(rows: T[], pick: (row: T) => number): number =>
  rows.reduce((sum, row) => sum + pick(row), 0);

/** 依分部分組，照分部的先後；沒有分部的一組排最後。 */
export const byLocation = <T extends { location: IncomeLesson["location"] }>(
  items: T[],
  order: (id: number | null | undefined) => number
) => {
  const groups = new Map<number | null, { location: IncomeLesson["location"]; items: T[] }>();
  for (const item of items) {
    const key = item.location?.id ?? null;
    const group = groups.get(key) ?? { location: item.location, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => order(a.location?.id) - order(b.location?.id));
};

// ---- 付老師 ----

export interface PayRow {
  teacherId: number;
  name: string;
  amount: number;
  lessons: { lesson: IncomeLesson; amount: number; formulas: string[] }[];
}

/** 這幾堂要付給每個人多少（分潤裡寫著老師的步驟）；自己排最後。 */
export const payRows = (lessons: IncomeLesson[], myTeacherId: number | null): PayRow[] => {
  const rows = new Map<number, PayRow>();
  for (const lesson of lessons) {
    for (const line of lesson.split?.lines ?? []) {
      if (line.teacherId === null) continue;
      const row = rows.get(line.teacherId) ?? { teacherId: line.teacherId, name: line.label, amount: 0, lessons: [] };
      row.amount += line.amount;
      const last = row.lessons[row.lessons.length - 1];
      if (last?.lesson === lesson) {
        last.amount += line.amount;
        last.formulas.push(line.formula);
      } else {
        row.lessons.push({ lesson, amount: line.amount, formulas: [line.formula] });
      }
      rows.set(line.teacherId, row);
    }
  }
  return [...rows.values()].sort(
    (a, b) => Number(a.teacherId === myTeacherId) - Number(b.teacherId === myTeacherId) || b.amount - a.amount
  );
};

/** 老師以外的步驟（場地費…）與最後留下的（水庫），同名的加在一起。 */
export const otherShares = (lessons: IncomeLesson[]) => {
  const collect = (lines: { label: string; amount: number }[]) => {
    const byLabel = new Map<string, number>();
    for (const line of lines) byLabel.set(line.label, (byLabel.get(line.label) ?? 0) + line.amount);
    return [...byLabel.entries()].map(([label, amount]) => ({ label, amount }));
  };
  return {
    costs: collect(lessons.flatMap((l) => l.split?.lines.filter((line) => line.teacherId === null) ?? [])),
    kept: collect(lessons.flatMap((l) => (l.split ? [l.split.remainder] : []))),
  };
};

/** 錢不在該在的人手上的學生；同一天上兩堂的加在一起。 */
export const flaggedStudents = (lessons: IncomeLesson[]) => {
  const rows = new Map<string, { name: string; flag: string; amount: number }>();
  for (const student of lessons.flatMap((l) => l.students)) {
    if (!student.flag) continue;
    const key = `${student.studentId}|${student.flag}`;
    const row = rows.get(key) ?? { name: student.name, flag: student.flag, amount: 0 };
    row.amount += student.amount;
    rows.set(key, row);
  }
  return [...rows.values()];
};

// ---- 課卡 ----

export interface CardGroup {
  key: string;
  /** 「丁丁 收」「別人代收」「還沒收款」 */
  label: string;
  /** 顏色跟著分部；null 是灰色。 */
  locationId: number | null;
  /** 錢已經在管錢的人手上＝實心；代收、還沒收款＝空心。 */
  solid: boolean;
  count: number;
  amount: number;
}

/**
 * 課卡的錢現在在誰手上：每個分部的帳主各一組、別人代收（各分部一組）、還沒收款一組。
 * 還沒開任何分部帳 → 只有「已收」一組。空的組不列。
 */
export const cardGroups = (cards: IncomeCard[], keepers: { locationId: number; name: string }[]): CardGroup[] => {
  const groups = new Map<string, CardGroup & { rank: number }>();
  const add = (key: string, rank: number, label: string, locationId: number | null, solid: boolean, card: IncomeCard) => {
    const group = groups.get(key) ?? { key, rank, label, locationId, solid, count: 0, amount: 0 };
    group.count += 1;
    group.amount += card.finalPrice;
    groups.set(key, group);
  };
  for (const card of cards) {
    const locationId = card.location?.id ?? null;
    const index = keepers.findIndex((k) => k.locationId === locationId);
    const place = index === -1 ? keepers.length : index;
    if (!card.isPaid) add("unpaid", 999, "還沒收款", null, false, card);
    else if (card.onBehalf) add(`behalf-${locationId}`, 500 + place, "別人代收", locationId, false, card);
    else if (index === -1) add("plain", 400, "已收", null, true, card);
    else add(`keeper-${index}`, index, `${keepers[index].name} 收`, locationId, true, card);
  }
  return [...groups.values()]
    .sort((a, b) => a.rank - b.rank)
    .map(({ key, label, locationId, solid, count, amount }) => ({ key, label, locationId, solid, count, amount }));
};

/** 還沒轉交的代收，依代收的人分組，金額大的在前。 */
export const behalfByCollector = (cards: IncomeCard[]) => {
  const groups = new Map<string, { key: string; name: string; cards: IncomeCard[] }>();
  for (const card of cards) {
    if (!card.onBehalf) continue;
    const key = String(card.receiverId);
    const group = groups.get(key) ?? { key, name: card.receiver ?? "沒記收款人", cards: [] };
    group.cards.push(card);
    groups.set(key, group);
  }
  const total = (g: { cards: IncomeCard[] }) => sumBy(g.cards, (c) => c.finalPrice);
  return [...groups.values()].sort((a, b) => total(b) - total(a));
};

const csvCell = (value: string | number): string => {
  // 名字可以由學生自己填：開頭是 = + - @ 的字，Excel 會當公式執行，前面加一撇。
  const text = typeof value === "string" && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** 開頭加 BOM，Excel 打開中文才不會亂碼。 */
const toCsv = (rows: (string | number)[][]) => "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\n");

/** 對帳用的 CSV（含未付款，另一欄標示）。 */
export const cardsToCsv = (cards: IncomeCard[]): string => {
  const rows = [
    ["日期", "學生", "課卡", "金額", "付款", "收款人", "分部", "代收"],
    ...cards.map((c) => [
      c.date,
      c.studentName,
      c.cardName,
      c.finalPrice,
      c.isPaid ? "已付款" : "未付款",
      c.receiver ?? "",
      c.location?.name ?? "",
      c.onBehalf ? "還沒轉交" : c.handedTo ? `已交給 ${c.handedTo.name}` : "",
    ]),
  ];
  return toCsv(rows);
};

const splitText = ({ split }: IncomeLesson): string =>
  split ? [...split.lines, split.remainder].map((line) => `${line.label} ${line.amount}`).join("、") : "";

/** 堂數收入的 CSV：一堂一列，分潤寫在同一格（「Sean 800、水庫 400」）。 */
export const lessonsToCsv = (lessons: IncomeLesson[]): string =>
  toCsv([
    ["日期", "時間", "課程", "分部", "人數", "收入", "分潤"],
    ...lessons.map((l) => [
      l.date,
      l.time,
      l.lessonName,
      l.location?.name ?? "",
      l.attendeeCount,
      l.revenue,
      splitText(l),
    ]),
  ]);

// ---- 總表 ----

export interface MonthWeek {
  /** 這一週落在本月的第一天與最後一天（YYYY-MM-DD）。 */
  start: string;
  end: string;
  /** 「12/1–6」「12/28–31」 */
  label: string;
}

/**
 * 把一個月切成週，週日起算——跟月曆的一排一排對齊，月初、月底那週只算本月的日子。
 */
export const monthWeeks = (month: string): MonthWeek[] => {
  const [year, m] = month.split("-").map(Number);
  const daysInMonth = new Date(year, m, 0).getDate();
  const weeks: MonthWeek[] = [];
  let startDay = 1;
  while (startDay <= daysInMonth) {
    const weekday = new Date(year, m - 1, startDay).getDay();
    const endDay = Math.min(daysInMonth, startDay + (6 - weekday));
    const key = (day: number) => `${month}-${String(day).padStart(2, "0")}`;
    weeks.push({
      start: key(startDay),
      end: key(endDay),
      label: startDay === endDay ? `${m}/${startDay}` : `${m}/${startDay}–${endDay}`,
    });
    startDay = endDay + 1;
  }
  return weeks;
};

export type TableDimension = "lesson" | "split" | "weekday";

export interface WeekRow {
  key: string;
  label: string;
  /** 依課程時：連到課程頁。 */
  lesson?: IncomeLesson;
  /** 每週一格；那週沒有任何一堂是 null（畫成「–」），跟「有上課但 $0」分得開。 */
  cells: (number | null)[];
  total: number;
}

const WEEKDAYS = ["週日", "週一", "週二", "週三", "週四", "週五", "週六"];

/** 每週表：依課程／依分潤（誰拿到多少）／依星期。金額大的在前。 */
export const weekRows = (lessons: IncomeLesson[], weeks: MonthWeek[], dimension: TableDimension): WeekRow[] => {
  const rows = new Map<string, WeekRow>();
  const add = (key: string, label: string, date: string, amount: number, lesson?: IncomeLesson) => {
    const row = rows.get(key) ?? { key, label, lesson, cells: weeks.map(() => null), total: 0 };
    const week = weeks.findIndex((w) => date >= w.start && date <= w.end);
    row.cells[week] = (row.cells[week] ?? 0) + amount;
    row.total += amount;
    rows.set(key, row);
  };
  for (const lesson of lessons) {
    if (dimension === "lesson") {
      add(String(lesson.lessonId), lesson.lessonName, lesson.date, lesson.revenue, lesson);
    } else if (dimension === "weekday") {
      const weekday = new Date(`${lesson.date}T00:00:00Z`).getUTCDay();
      add(String(weekday), WEEKDAYS[weekday], lesson.date, lesson.revenue);
    } else if (lesson.split) {
      for (const line of lesson.split.lines) {
        add(line.teacherId === null ? line.label : `t-${line.teacherId}`, line.label, lesson.date, line.amount);
      }
      add(`r-${lesson.split.remainder.label}`, lesson.split.remainder.label, lesson.date, lesson.split.remainder.amount);
    }
  }
  return [...rows.values()].sort((a, b) => b.total - a.total);
};
