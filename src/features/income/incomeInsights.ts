import type { IncomeCard, IncomeLesson } from "./types";

/** 收入頁的純推導：付給誰多少、課卡是誰收的、每週表、CSV。資料都已經在前端，不另外打 API。 */

export const sumBy = <T>(rows: T[], pick: (row: T) => number): number =>
  rows.reduce((sum, row) => sum + pick(row), 0);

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
  /** 「丁丁收」「別人代收」「還沒收款」 */
  label: string;
  tone: "first" | "second" | "behalf" | "unpaid" | "plain";
  count: number;
  amount: number;
}

/**
 * 課卡的錢現在在誰手上：每個分部的帳主各一組、別人代收一組、還沒收款一組。
 * 還沒開任何分部帳 → 只有「已收」一組。空的組不列。
 */
export const cardGroups = (cards: IncomeCard[], keepers: { locationId: number; name: string }[]): CardGroup[] => {
  const groups = new Map<string, CardGroup>();
  const add = (key: string, label: string, tone: CardGroup["tone"], card: IncomeCard) => {
    const group = groups.get(key) ?? { key, label, tone, count: 0, amount: 0 };
    group.count += 1;
    group.amount += card.finalPrice;
    groups.set(key, group);
  };
  for (const card of cards) {
    const index = keepers.findIndex((k) => k.locationId === card.location?.id);
    if (!card.isPaid) add("unpaid", "還沒收款", "unpaid", card);
    else if (card.onBehalf) add("behalf", "別人代收", "behalf", card);
    else if (index === -1) add("plain", "已收", "plain", card);
    else add(`keeper-${index}`, `${keepers[index].name} 收`, index === 0 ? "first" : "second", card);
  }
  const order = (key: string) => (key.startsWith("keeper-") ? Number(key.slice(7)) : { plain: 97, behalf: 98, unpaid: 99 }[key] ?? 97);
  return [...groups.values()].sort((a, b) => order(a.key) - order(b.key));
};

const csvCell = (value: string | number): string => {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** 對帳用的 CSV（含未付款，另一欄標示）。開頭加 BOM，Excel 打開中文才不會亂碼。 */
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
      c.onBehalf ? "是" : "",
    ]),
  ];
  return "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\n");
};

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
  /** 依課程時：連到課程頁、帶舞種圓點。 */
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
