import { z } from "zod";

/**
 * 分部帳（/income/book/[locationId]）：某個分部的錢歸一個人管時，那個人手上的帳。
 * 這裡是純函式與型別，伺服器（src/service/locationBook.ts）撈資料、畫面做篩選與加總。
 */
const dateKey = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);

export const locationBookSchema = z.object({
  /** 錢在誰手上：這個人收的才算收入。 */
  ownerUserId: z.number().int().positive(),
  /** 從哪天起算（台北日期，含當天）。 */
  startDate: dateKey,
  /** 晚一點才算進來的課：lessonId → 起算日。沒列的課跟著 startDate。 */
  lessonStarts: z.record(z.string().regex(/^\d+$/), dateKey).default({}),
});
export type LocationBookConfig = z.infer<typeof locationBookSchema>;

export const parseLocationBook = (value: unknown): LocationBookConfig | null => {
  const parsed = locationBookSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

/** 這門課從哪天開始算進帳裡：不會早於整本帳的起算日。 */
export const lessonStart = (config: LocationBookConfig, lessonId: number) => {
  const own = config.lessonStarts[lessonId];
  return own && own > config.startDate ? own : config.startDate;
};

export const ENTRY_LABEL = {
  card: "課卡收入",
  term: "整期收入",
  dropIn: "單堂收入",
  teacher: "教師費",
  venue: "場地費",
} as const;
export type EntryKind = keyof typeof ENTRY_LABEL;

/** 收支的一筆；支出是負數。 */
export interface BookEntry {
  key: string;
  date: string;
  kind: EntryKind;
  note: string;
  amount: number;
  /** 哪個班；課卡各班通用 → null。 */
  className: string | null;
}

/** 上課的一堂。沒設分潤時 lines／remainder 是 null。 */
export interface BookSession {
  periodId: number;
  lessonId: number;
  lessonName: string;
  className: string;
  date: string;
  attendeeCount: number;
  income: number;
  lines: { label: string; amount: number; isTeacher: boolean }[] | null;
  remainder: { label: string; amount: number } | null;
  /** 這堂扣到「不是帳主收的錢」的卡：有上課、帳主沒收到錢。 */
  otherCards: { studentName: string; holder: string; amount: number }[];
}

/** 還沒上完的課卡／整期。 */
export interface BookCard {
  key: string;
  studentId: number;
  studentName: string;
  name: string;
  /** 誰收的錢。 */
  holder: string;
  /** 是帳主在起算日之後收的 → 算進「還沒上完的課」。 */
  mine: boolean;
  remaining: number;
  total: number;
  value: number;
  className: string | null;
}

export const teacherFee = (s: BookSession) =>
  s.lines && s.lines.reduce((sum, l) => sum + (l.isTeacher ? l.amount : 0), 0);
export const venueFee = (s: BookSession) =>
  s.lines && s.lines.reduce((sum, l) => sum + (l.isTeacher ? 0 : l.amount), 0);

const sumOf = <T,>(rows: T[], pick: (row: T) => number) => rows.reduce((sum, row) => sum + pick(row), 0);

/** 起算月到這個月，一個月都不漏；還沒到的月份不列。 */
export function monthsBetween(from: string, to: string): string[] {
  const months: string[] = [];
  let [y, m] = from.split("-").map(Number);
  for (;;) {
    const key = `${y}-${String(m).padStart(2, "0")}`;
    if (key > to.slice(0, 7)) return months;
    months.push(key);
    if (++m > 12) [y, m] = [y + 1, 1];
  }
}

/** 最上面五個數字：永遠是整本帳，不跟著篩選變。 */
export function bookTotals(entries: BookEntry[], cards: BookCard[]) {
  const income = sumOf(entries, (e) => Math.max(e.amount, 0));
  const expense = -sumOf(entries, (e) => Math.min(e.amount, 0));
  const owed = Math.round(sumOf(cards, (c) => (c.mine ? c.value : 0)));
  return { income, expense, balance: income - expense, owed, available: income - expense - owed };
}

export function monthRows(entries: BookEntry[], months: string[]) {
  let balance = 0;
  return months.map((month) => {
    const rows = entries.filter((e) => e.date.startsWith(month));
    const income = sumOf(rows, (e) => Math.max(e.amount, 0));
    const teacher = -sumOf(rows, (e) => (e.kind === "teacher" ? e.amount : 0));
    const venue = -sumOf(rows, (e) => (e.kind === "venue" ? e.amount : 0));
    const net = income - teacher - venue;
    balance += net;
    return { month, income, teacher, venue, expense: teacher + venue, net, balance };
  });
}

/** 各班別。`unsplit` = 有幾堂還沒設分潤（那幾堂的老師費、場地費沒算到）。 */
export function classRows(sessions: BookSession[]) {
  const byClass = new Map<string, BookSession[]>();
  for (const s of sessions) byClass.set(s.className, [...(byClass.get(s.className) ?? []), s]);
  return [...byClass.entries()].map(([className, rows]) => {
    const split = rows.filter((s) => s.lines);
    return {
      className,
      sessions: rows.length,
      unsplit: rows.length - split.length,
      income: sumOf(rows, (s) => s.income),
      teacher: sumOf(split, (s) => teacherFee(s) ?? 0),
      venue: sumOf(split, (s) => venueFee(s) ?? 0),
      remainder: sumOf(split, (s) => s.remainder?.amount ?? 0),
      averageAttendees: sumOf(rows, (s) => s.attendeeCount) / rows.length,
    };
  });
}
