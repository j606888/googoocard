import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { locationSummarySelect } from "@/lib/locations";
import { parseRevenueSplit } from "@/lib/revenueSplit";
import { parseTaipeiMonthRange, toTaipeiDateKey } from "@/lib/taipei-date";
import { splitIncludes, teacherShare } from "@/lib/teacherPay";
import { periodIncomes } from "@/service/lessonStats";

/**
 * 老師薪資＝課程「分潤」規則裡寫著這個人的那幾步，一堂一堂加起來。
 * 只算這個月已點名的時段（跟收入頁同一條規則）；每堂收入跟這一期頁一樣先取整再分，
 * 所以這裡的數字跟課程頁「每一堂分到多少」一模一樣。沒設分潤的課不算、也不猜。
 */
async function splitPeriodsInMonth(classroomId: number, month: string) {
  const { start, end } = parseTaipeiMonthRange(month);
  const where: Prisma.LessonPeriodWhereInput = {
    attendanceTakenAt: { not: null },
    startTime: { gte: start, lt: end },
    lesson: { classroomId, revenueSplit: { not: Prisma.DbNull } },
  };
  const [periods, incomes] = await Promise.all([
    prisma.lessonPeriod.findMany({
      where,
      orderBy: [{ startTime: "asc" }, { id: "asc" }],
      select: {
        id: true,
        startTime: true,
        lesson: {
          select: { id: true, name: true, revenueSplit: true, location: { select: locationSummarySelect } },
        },
      },
    }),
    periodIncomes(where),
  ]);
  const incomeById = new Map(incomes.map((income) => [income.periodId, income]));

  return periods.flatMap((period) => {
    const split = parseRevenueSplit(period.lesson.revenueSplit);
    const income = incomeById.get(period.id);
    if (!split || !income) return [];
    return [
      {
        ...period,
        split,
        income: Math.round(income.revenue),
        attendeeCount: income.attendeeCount,
        termEnrolledCount: income.termEnrolledCount,
      },
    ];
  });
}

/** 老師列表：這個月每個人分到多少、幾堂、最近一堂哪天。 */
export async function monthlyPayByTeacher(classroomId: number, month: string) {
  const periods = await splitPeriodsInMonth(classroomId, month);
  const pay = new Map<number, { amount: number; periodCount: number; lastStart: Date }>();
  for (const period of periods) {
    const ids = new Set(period.split.steps.flatMap((step) => (step.teacherId ? [step.teacherId] : [])));
    for (const teacherId of ids) {
      const share = teacherShare(period.income, period.split, teacherId);
      if (!share) continue;
      const row = pay.get(teacherId) ?? { amount: 0, periodCount: 0, lastStart: period.startTime };
      row.amount += share.amount;
      row.periodCount += 1;
      if (period.startTime > row.lastStart) row.lastStart = period.startTime;
      pay.set(teacherId, row);
    }
  }
  return pay;
}

/**
 * 老師細節頁「薪資」分頁：這個月一天一張單——每堂幾個人、這堂收入、怎麼分、他分到多少。
 * 另外列出他教／協助、這個月上過，卻沒算到他的課（沒設分潤，或規則裡沒有他），提醒去設。
 */
export async function getTeacherPay(teacherId: number, classroomId: number, month: string) {
  const teacher = await prisma.teacher.findFirst({ where: { id: teacherId, classroomId }, select: { id: true } });
  if (!teacher) return null;

  const { start, end } = parseTaipeiMonthRange(month);
  const [periods, ownLessons] = await Promise.all([
    splitPeriodsInMonth(classroomId, month),
    prisma.lesson.findMany({
      where: {
        classroomId,
        OR: [{ teachers: { some: { teacherId } } }, { assistants: { some: { teacherId } } }],
        periods: { some: { attendanceTakenAt: { not: null }, startTime: { gte: start, lt: end } } },
      },
      select: { id: true, name: true, revenueSplit: true },
      orderBy: { id: "asc" },
    }),
  ]);

  const rows = periods.flatMap((period) => {
    const share = teacherShare(period.income, period.split, teacherId);
    if (!share) return [];
    return [
      {
        periodId: period.id,
        lessonId: period.lesson.id,
        lessonName: period.lesson.name,
        location: period.lesson.location,
        startTime: period.startTime,
        attendeeCount: period.attendeeCount,
        termEnrolledCount: period.termEnrolledCount,
        income: period.income,
        amount: share.amount,
        formulas: share.formulas,
      },
    ];
  });

  // 一天一張，新的在上；同一天裡照上課時間。
  const days = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = toTaipeiDateKey(row.startTime);
    days.set(key, [...(days.get(key) ?? []), row]);
  }

  return {
    month,
    total: rows.reduce((sum, row) => sum + row.amount, 0),
    periodCount: rows.length,
    days: [...days.entries()]
      .sort(([a], [b]) => (a < b ? 1 : -1))
      .map(([date, periods]) => ({ date, total: periods.reduce((sum, p) => sum + p.amount, 0), periods })),
    unsplitLessons: ownLessons
      .map((lesson) => ({ lesson, split: parseRevenueSplit(lesson.revenueSplit) }))
      .filter(({ split }) => !splitIncludes(split, teacherId))
      .map(({ lesson, split }) => ({ id: lesson.id, name: lesson.name, hasSplit: split !== null })),
  };
}
