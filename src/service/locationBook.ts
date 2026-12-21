import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { badRequest, notFound } from "@/lib/apiError";
import { formatCardSerial } from "@/lib/cardSerial";
import {
  ENTRY_LABEL,
  lessonStart,
  monthsBetween,
  parseLocationBook,
  type BookCard,
  type BookEntry,
  type BookSession,
  type LocationBookConfig,
} from "@/lib/locationBook";
import { computeSplit, parseRevenueSplit } from "@/lib/revenueSplit";
import { addDaysToDateKey, parseTaipeiDateRange, toTaipeiDateKey } from "@/lib/taipei-date";
import { periodIncomes } from "@/service/lessonStats";

/** 別人收的卡：這個分部最近幾天內用過才列進「課卡」，太久沒來的當作不存在。 */
const RECENT_DAYS = 90;

const paymentSelect = {
  isPaid: true,
  paidAt: true,
  paidByUserId: true,
  paidBy: { select: { name: true } },
} as const;

type Payment = { isPaid: boolean; paidAt: Date | null; paidByUserId: number | null; paidBy: { name: string } | null };

/** 設定畫面要的：可以選誰、這個分部有哪些還在上（或起算後上過）的課。 */
async function bookSetup(locationId: number, classroomId: number, config: LocationBookConfig | null) {
  const since = config ? parseTaipeiDateRange(config.startDate).start : new Date(Date.now() - RECENT_DAYS * 86_400_000);
  const [members, lessons] = await Promise.all([
    prisma.membership.findMany({
      where: { classroomId },
      select: { user: { select: { id: true, name: true } } },
      orderBy: { id: "asc" },
    }),
    prisma.lesson.findMany({
      where: { classroomId, locationId, OR: [{ status: "inProgress" }, { periods: { some: { startTime: { gte: since } } } }] },
      select: { id: true, name: true },
      orderBy: { id: "asc" },
    }),
  ]);
  return { members: members.map((m) => m.user), lessons };
}

async function findLocation(locationId: number, classroomId: number) {
  const location = await prisma.location.findFirst({
    where: { id: locationId, classroomId },
    select: { id: true, name: true, book: true },
  });
  if (!location) throw notFound("Location");
  return location;
}

export async function saveLocationBook(locationId: number, classroomId: number, config: LocationBookConfig) {
  await findLocation(locationId, classroomId);
  const [member, lessons] = await Promise.all([
    prisma.membership.findFirst({ where: { classroomId, userId: config.ownerUserId }, select: { id: true } }),
    prisma.lesson.findMany({ where: { classroomId, locationId }, select: { id: true } }),
  ]);
  if (!member) throw badRequest("INVALID_OWNER");
  const ids = new Set(lessons.map((l) => String(l.id)));
  const lessonStarts = Object.fromEntries(Object.entries(config.lessonStarts).filter(([id]) => ids.has(id)));
  await prisma.location.update({ where: { id: locationId }, data: { book: { ...config, lessonStarts } } });
  return { ok: true };
}

/**
 * 整本帳。算法：
 * - 收入＝帳主在起算日之後收的錢：這個分部的單堂、整期，加上他收的課卡
 *   （課卡不綁分部，所以認「誰收的」；轉換／轉讓的卡沒有金流，不算）。
 * - 支出＝已點名的每一堂照分潤規則分出去的：寫著老師的步驟是教師費，其他是場地費。
 *   系統還沒記「付了沒」，一律當上課那天就付。沒設分潤的課不猜。
 */
export async function getLocationBook(locationId: number, classroomId: number) {
  const location = await findLocation(locationId, classroomId);
  const config = parseLocationBook(location.book);
  const setup = await bookSetup(locationId, classroomId, config);
  const base = { location: { id: location.id, name: location.name }, config, setup };
  if (!config) return { ...base, ownerName: "", months: [], entries: [], sessions: [], cards: [] };

  const today = toTaipeiDateKey(new Date());
  const start = parseTaipeiDateRange(config.startDate).start;
  const owner = await prisma.user.findUnique({ where: { id: config.ownerUserId }, select: { name: true } });
  const ownerName = owner?.name ?? "";

  const lessonSelect = {
    id: true,
    name: true,
    revenueSplit: true,
    group: { select: { name: true } },
  } satisfies Prisma.LessonSelect;
  const periodWhere: Prisma.LessonPeriodWhereInput = {
    attendanceTakenAt: { not: null },
    startTime: { gte: start },
    lesson: { classroomId, locationId },
  };

  const [periods, incomes, dropIns, enrollments, allCards, recent] = await Promise.all([
    prisma.lessonPeriod.findMany({
      where: periodWhere,
      orderBy: [{ startTime: "asc" }, { id: "asc" }],
      select: {
        id: true,
        startTime: true,
        lesson: { select: lessonSelect },
        attendanceRecords: {
          where: { studentCardId: { not: null }, dropInCharge: null },
          select: { studentCardId: true, sessionsUsed: true, student: { select: { name: true } } },
        },
      },
    }),
    periodIncomes(periodWhere),
    prisma.dropInCharge.findMany({
      where: {
        isPaid: true,
        paidByUserId: config.ownerUserId,
        paidAt: { gte: start },
        amount: { gt: 0 },
        attendanceRecord: { lessonPeriod: { lesson: { classroomId, locationId } } },
      },
      select: {
        id: true,
        amount: true,
        paidAt: true,
        attendanceRecord: {
          select: {
            student: { select: { name: true } },
            lessonPeriod: { select: { startTime: true, lesson: { select: lessonSelect } } },
          },
        },
      },
    }),
    prisma.lessonEnrollment.findMany({
      where: { isPaid: true, paidByUserId: config.ownerUserId, paidAt: { gte: start }, lesson: { classroomId, locationId } },
      select: {
        id: true,
        price: true,
        sessions: true,
        paidAt: true,
        student: { select: { id: true, name: true } },
        lesson: {
          select: {
            ...lessonSelect,
            periods: { orderBy: [{ startTime: "asc" }, { id: "asc" }], select: { attendanceTakenAt: true } },
          },
        },
      },
    }),
    // 轉換／轉讓的卡要往回找當初是誰收的錢，所以整間教室的卡都要（幾百張）。
    prisma.studentCard.findMany({
      where: { student: { classroomId } },
      select: {
        id: true,
        origin: true,
        serialNumber: true,
        finalPrice: true,
        totalSessions: true,
        remainingSessions: true,
        expiredAt: true,
        ...paymentSelect,
        card: { select: { name: true } },
        student: { select: { id: true, name: true } },
        convertedFrom: { select: { id: true } },
        transferredFrom: { select: { id: true } },
      },
      orderBy: { id: "desc" },
    }),
    prisma.attendanceRecord.findMany({
      where: {
        studentCardId: { not: null },
        lessonPeriod: {
          startTime: { gte: parseTaipeiDateRange(addDaysToDateKey(today, -RECENT_DAYS)).start },
          lesson: { classroomId, locationId },
        },
      },
      select: { studentCardId: true },
      distinct: ["studentCardId"],
    }),
  ]);

  const classOf = (lesson: { name: string; group: { name: string } | null }) => lesson.group?.name ?? lesson.name;
  const counted = (lessonId: number, date: string) => date >= lessonStart(config, lessonId);

  // ---- 每張卡是誰收的錢 ----
  const isOwners = (p: Payment) => p.isPaid && p.paidByUserId === config.ownerUserId && p.paidAt !== null && p.paidAt >= start;
  const holderOf = (p: Payment) => {
    if (!p.isPaid) return "還沒付款";
    if (p.paidByUserId === config.ownerUserId && !isOwners(p)) return `${ownerName}（起算前）`;
    return p.paidBy?.name ?? "沒記錄";
  };
  const cardById = new Map(allCards.map((c) => [c.id, c]));
  /** 原卡（可能合併自好幾張）；轉換鏈不會成環，但壞資料也不要卡死。 */
  const roots = (id: number, seen = new Set<number>()): (typeof allCards)[number][] => {
    const card = cardById.get(id);
    if (!card || seen.has(id)) return [];
    seen.add(id);
    if (card.origin === "PURCHASE") return [card];
    const from = [...card.convertedFrom, ...(card.transferredFrom ? [card.transferredFrom] : [])];
    const found = from.flatMap((f) => roots(f.id, seen));
    return found.length > 0 ? found : [card];
  };
  const payer = new Map(
    allCards.map((card) => {
      const from = roots(card.id);
      const notMine = from.find((r) => !isOwners(r));
      return [card.id, { mine: !notMine, holder: notMine ? holderOf(notMine) : ownerName }];
    })
  );
  const unitPrice = (c: { finalPrice: number; totalSessions: number }) => (c.totalSessions > 0 ? c.finalPrice / c.totalSessions : 0);

  // ---- 上課 ----
  const incomeById = new Map(incomes.map((i) => [i.periodId, i]));
  const sessions: BookSession[] = periods.flatMap((period) => {
    const date = toTaipeiDateKey(period.startTime);
    const income = incomeById.get(period.id);
    if (!income || !counted(period.lesson.id, date)) return [];
    const split = parseRevenueSplit(period.lesson.revenueSplit);
    const shares = split && computeSplit(income.revenue, split);
    return [
      {
        periodId: period.id,
        lessonId: period.lesson.id,
        lessonName: period.lesson.name,
        className: classOf(period.lesson),
        date,
        attendeeCount: income.attendeeCount,
        income: Math.round(income.revenue),
        lines: shares && shares.lines.map((l) => ({ label: l.label, amount: l.amount, isTeacher: l.teacherId !== null })),
        remainder: shares && shares.remainder,
        otherCards: period.attendanceRecords.flatMap((record) => {
          const card = cardById.get(record.studentCardId ?? 0);
          const paid = card && payer.get(card.id);
          if (!card || !paid || paid.mine) return [];
          return [{ studentName: record.student.name, holder: paid.holder, amount: Math.round(unitPrice(card) * record.sessionsUsed) }];
        }),
      },
    ];
  });

  // ---- 收支 ----
  const entries: BookEntry[] = [];
  for (const card of allCards) {
    if (card.origin !== "PURCHASE" || card.finalPrice <= 0 || !isOwners(card)) continue;
    entries.push({
      key: `card-${card.id}`,
      date: toTaipeiDateKey(card.paidAt!),
      kind: "card",
      note: `${card.student.name}・${card.card.name} ${formatCardSerial(card.serialNumber)}`,
      amount: card.finalPrice,
      className: null,
    });
  }
  const paidEnrollments = enrollments.filter((e) => counted(e.lesson.id, toTaipeiDateKey(e.paidAt!)));
  for (const e of paidEnrollments) {
    if (e.price <= 0) continue;
    entries.push({
      key: `term-${e.id}`,
      date: toTaipeiDateKey(e.paidAt!),
      kind: "term",
      note: `${e.student.name}・${e.lesson.name}`,
      amount: e.price,
      className: classOf(e.lesson),
    });
  }
  for (const d of dropIns) {
    const { student, lessonPeriod } = d.attendanceRecord;
    if (!counted(lessonPeriod.lesson.id, toTaipeiDateKey(lessonPeriod.startTime))) continue;
    entries.push({
      key: `dropin-${d.id}`,
      date: toTaipeiDateKey(d.paidAt!),
      kind: "dropIn",
      note: `${student.name}・${lessonPeriod.lesson.name}`,
      amount: d.amount,
      className: classOf(lessonPeriod.lesson),
    });
  }
  for (const s of sessions) {
    s.lines?.forEach((line, i) => {
      if (line.amount === 0) return;
      entries.push({
        key: `period-${s.periodId}-${i}`,
        date: s.date,
        kind: line.isTeacher ? "teacher" : "venue",
        note: line.isTeacher ? `${line.label}・${s.lessonName}` : `${s.lessonName}${line.label === ENTRY_LABEL.venue ? "" : `・${line.label}`}`,
        amount: -line.amount,
        className: s.className,
      });
    });
  }
  // 同一天先收後付，看起來才不會中途變負的。
  entries.sort((a, b) => (a.date === b.date ? Number(a.amount < 0) - Number(b.amount < 0) : a.date < b.date ? -1 : 1));

  // ---- 課卡：帳主收的全部，加上別人收、最近在這個分部用過的 ----
  const recentIds = new Set(recent.map((r) => r.studentCardId));
  const now = new Date();
  const cards: BookCard[] = [
    ...allCards.flatMap((card) => {
      const paid = payer.get(card.id)!;
      if (card.remainingSessions <= 0 || (card.expiredAt && card.expiredAt <= now)) return [];
      if (!paid.mine && !recentIds.has(card.id)) return [];
      return [
        {
          key: `card-${card.id}`,
          studentId: card.student.id,
          studentName: card.student.name,
          name: `${card.card.name} ${formatCardSerial(card.serialNumber)}`,
          holder: paid.holder,
          mine: paid.mine,
          remaining: card.remainingSessions,
          total: card.totalSessions,
          value: unitPrice(card) * card.remainingSessions,
          className: null,
        },
      ];
    }),
    ...paidEnrollments.flatMap((e) => {
      const taken = e.lesson.periods.slice(0, e.sessions).filter((p) => p.attendanceTakenAt).length;
      const remaining = e.sessions - taken;
      if (remaining <= 0) return [];
      return [
        {
          key: `term-${e.id}`,
          studentId: e.student.id,
          studentName: e.student.name,
          name: `整期 ${e.lesson.name}`,
          holder: ownerName,
          mine: true,
          remaining,
          total: e.sessions,
          value: (e.price / e.sessions) * remaining,
          className: classOf(e.lesson),
        },
      ];
    }),
  ].sort((a, b) => Number(b.mine) - Number(a.mine));

  return { ...base, ownerName, months: monthsBetween(config.startDate, today), entries, sessions, cards };
}

export type LocationBook = Awaited<ReturnType<typeof getLocationBook>>;
