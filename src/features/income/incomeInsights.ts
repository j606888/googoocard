import type { CardPurchase, DailyTotal, CardMonthlyTotal } from "./types";

/**
 * 收入頁的純推導：月總額、卡種拆分、CSV。資料都已經在前端（月列表與單月明細），
 * 不另外打 API。課卡營收的定義跟 card-monthly 一致：只算已付款。
 */

/** 某月的課程收入：從每日列表加總。 */
export const sessionMonthTotal = (days: DailyTotal[], month: string): number =>
  days.reduce((sum, d) => (d.date.startsWith(month) ? sum + d.totalRevenue : sum), 0);

/** 某月的課卡收入（已付款），沒有資料回 0。 */
export const cardMonthTotal = (months: CardMonthlyTotal[], month: string): number =>
  months.find((m) => m.month === month)?.totalRevenue ?? 0;

export interface CardTypeTotal {
  cardName: string;
  count: number;
  revenue: number;
}

/** 依卡種加總已付款的購買，金額大的在前。 */
export const groupPurchasesByCard = (purchases: CardPurchase[]): CardTypeTotal[] => {
  const byName = new Map<string, CardTypeTotal>();
  for (const p of purchases) {
    if (!p.isPaid) continue;
    const entry = byName.get(p.cardName) ?? { cardName: p.cardName, count: 0, revenue: 0 };
    entry.count += 1;
    entry.revenue += p.finalPrice;
    byName.set(p.cardName, entry);
  }
  return [...byName.values()].sort((a, b) => b.revenue - a.revenue);
};

const csvCell = (value: string | number): string => {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** 對帳用的 CSV（含未付款，另一欄標示）。開頭加 BOM，Excel 打開中文才不會亂碼。 */
export const purchasesToCsv = (purchases: CardPurchase[]): string => {
  const rows = [
    ["日期", "學生", "課卡", "金額", "付款"],
    ...purchases.map((p) => [p.date, p.studentName, p.cardName, p.finalPrice, p.isPaid ? "已付款" : "未付款"]),
  ];
  return "﻿" + rows.map((row) => row.map(csvCell).join(",")).join("\n");
};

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

/**
 * 每堂課每週的收入：一列一堂課，每週一格；那週沒點過名是 null（畫成「–」），
 * 跟「有上課但 $0」分得開。
 */
export const lessonWeekGrid = <L extends { periods: { date: string; revenue: number }[] }>(
  lessons: L[],
  weeks: MonthWeek[]
): { lesson: L; cells: (number | null)[] }[] =>
  lessons.map((lesson) => ({
    lesson,
    cells: weeks.map((week) => {
      const inWeek = lesson.periods.filter((p) => p.date >= week.start && p.date <= week.end);
      return inWeek.length === 0 ? null : inWeek.reduce((sum, p) => sum + p.revenue, 0);
    }),
  }));
