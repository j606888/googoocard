import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { ApiError, badRequest, notFound } from "@/lib/apiError";
import { formatCardSerial } from "@/lib/cardSerial";
import {
  owedDiffs,
  payees,
  payTotalOf,
  slipTotals,
  type MoneyKind,
  type SlipAdjustment,
  type SlipSession,
  type SlipSnapshot,
} from "@/lib/daySettlement";
import { dropInLabel } from "@/lib/dropInOptions";
import { lessonStart, type LocationBookConfig } from "@/lib/locationBook";
import { parseLocationBook } from "@/lib/locationBookSchema";
import { computeSplit, parseRevenueSplit } from "@/lib/revenueSplit";
import { isAdminRole } from "@/lib/roles";
import { parseTaipeiDateRange, toTaipeiDateKey, toTaipeiTime } from "@/lib/taipei-date";
import { keeperIds } from "@/service/cardHandover";
import { getIncomeMonth, type PayKind } from "@/service/incomeMonth";
import { periodIncomes } from "@/service/lessonStats";

/**
 * 當日結算單：一個分部、一天一張（規則見 docs/architecture.md「當日結算單」）。
 * - 只給開了分部帳的分部用；能看能鎖的是管理員和帳主。
 * - 薪水全付、不抵扣代收；代收的錢整筆交過來，另外一區按「收到了」。
 * - 還沒鎖的即時算、不存。鎖住 = 錢付了：存快照，之後的變動列在下一張還沒鎖的單上。
 */
interface Actor {
  classroomId: number;
  userId: number;
  role: string;
}

const dateOf = (key: string) => new Date(`${key}T00:00:00.000Z`);
const keyOf = (date: Date) => date.toISOString().slice(0, 10);
const snapshotOf = (json: Prisma.JsonValue) => json as unknown as SlipSnapshot;

async function openBook(locationId: number, { classroomId, userId, role }: Actor) {
  const location = await prisma.location.findFirst({
    where: { id: locationId, classroomId },
    select: { id: true, name: true, book: true },
  });
  if (!location) throw notFound("Location");
  const config = parseLocationBook(location.book);
  if (!config) throw badRequest("BOOK_NOT_OPEN", "This location has no ledger settings yet");
  if (!isAdminRole(role) && config.ownerUserId !== userId) {
    throw new ApiError(403, "NOT_MONEY_KEEPER", "Only an admin or the money keeper can do this");
  }
  const [owner, ownerTeacher] = await Promise.all([
    prisma.user.findUnique({ where: { id: config.ownerUserId }, select: { name: true } }),
    prisma.teacher.findFirst({ where: { classroomId, userId: config.ownerUserId }, select: { id: true } }),
  ]);
  return { location, config, ownerName: owner?.name ?? "", ownerTeacherId: ownerTeacher?.id ?? null };
}

type Book = Awaited<ReturnType<typeof openBook>>;

/**
 * 起算後到今天，這個分部的每個時段（手動結束的課，結束之後的不算）。
 * `settled` = 已經在鎖住的單上的時段：後來把起算日改晚，付過的還是算數。
 */
async function countedPeriods(book: Book, classroomId: number, settled: Set<number>) {
  const { config, location } = book;
  const periods = await prisma.lessonPeriod.findMany({
    where: {
      startTime: { lt: parseTaipeiDateRange(toTaipeiDateKey(new Date())).end },
      OR: [{ startTime: { gte: parseTaipeiDateRange(config.startDate).start } }, { id: { in: [...settled] } }],
      lesson: { classroomId, locationId: location.id },
    },
    orderBy: [{ startTime: "asc" }, { id: "asc" }],
    select: {
      id: true,
      startTime: true,
      attendanceTakenAt: true,
      lesson: { select: { id: true, name: true, endedAt: true, revenueSplit: true } },
    },
  });
  return periods
    .map((p) => ({ ...p, date: toTaipeiDateKey(p.startTime) }))
    .filter((p) => settled.has(p.id) || p.date >= lessonStart(config, p.lesson.id))
    .filter((p) => p.attendanceTakenAt || !p.lesson.endedAt || p.startTime < p.lesson.endedAt);
}

type CountedPeriod = Awaited<ReturnType<typeof countedPeriods>>[number];

/** 這些時段的分潤（跟收入頁、老師薪資同一套：收入先取整再照規則分）。 */
async function sessionsOf(periods: CountedPeriod[]): Promise<SlipSession[]> {
  const incomes = new Map((await periodIncomes({ id: { in: periods.map((p) => p.id) } })).map((i) => [i.periodId, i]));
  return periods.map((period) => {
    const income = incomes.get(period.id)!;
    const taken = period.attendanceTakenAt !== null;
    const split = taken ? parseRevenueSplit(period.lesson.revenueSplit) : null;
    const shares = split && computeSplit(income.revenue, split);
    return {
      periodId: period.id,
      lessonId: period.lesson.id,
      lessonName: period.lesson.name.trim(),
      time: toTaipeiTime(period.startTime),
      taken,
      attendeeCount: taken ? income.attendeeCount : 0,
      income: taken ? Math.round(income.revenue) : 0,
      byKind: { card: 0, dropIn: 0, term: 0 },
      lines: shares && shares.lines,
      remainder: shares && shares.remainder,
      students: [],
      unpaid: [],
    };
  });
}

/** 補上每堂來了誰、怎麼付、各算多少，誰還沒付（金額跟收入頁同一份資料）。 */
async function withStudents(sessions: SlipSession[], { classroomId, userId, role }: Actor, date: string) {
  const inThese = { lessonPeriodId: { in: sessions.map((s) => s.periodId) } };
  const [month, records, leaves] = await Promise.all([
    getIncomeMonth(classroomId, userId, role, date.slice(0, 7)),
    prisma.attendanceRecord.findMany({
      where: inThese,
      select: {
        lessonPeriodId: true,
        studentId: true,
        sessionsUsed: true,
        studentCard: { select: { card: { select: { name: true } } } },
        dropInCharge: { select: { optionName: true } },
      },
    }),
    prisma.periodLeave.findMany({ where: inThese, select: { lessonPeriodId: true, enrollment: { select: { studentId: true } } } }),
  ]);
  const keyFor = (periodId: number, studentId: number) => `${periodId}-${studentId}`;
  const recordOf = new Map(records.map((r) => [keyFor(r.lessonPeriodId, r.studentId), r]));
  const onLeave = new Set(leaves.map((l) => keyFor(l.lessonPeriodId, l.enrollment.studentId)));
  const howOf = (periodId: number, s: { studentId: number; kind: PayKind; present: boolean }) => {
    const key = keyFor(periodId, s.studentId);
    const record = recordOf.get(key);
    if (s.kind === "none") return "還沒扣卡";
    if (s.kind === "term") return s.present ? "整期" : `整期 · ${onLeave.has(key) ? "請假" : "曠課"}`;
    if (s.kind === "dropIn") return ["單堂", record?.dropInCharge?.optionName].filter(Boolean).join(" · ");
    const used = record?.sessionsUsed ?? 1;
    return `${record?.studentCard?.card.name ?? "課卡"}${used > 1 ? ` −${used}` : ""}`;
  };
  const byId = new Map(month.lessons.map((l) => [l.periodId, l]));
  return sessions.map((session) => {
    const students = byId.get(session.periodId)?.students ?? [];
    const of = (kind: MoneyKind) =>
      Math.round(students.filter((s) => s.kind === kind).reduce((total, s) => total + s.amount, 0));
    return {
      ...session,
      byKind: { card: of("card"), dropIn: of("dropIn"), term: of("term") },
      students: students.map((s) => ({
        studentId: s.studentId,
        name: s.name,
        how: howOf(session.periodId, s),
        amount: s.kind === "none" ? null : s.amount,
        unpaid: s.flag === "還沒付款",
      })),
      unpaid: students.filter((s) => s.flag === "還沒付款").map((s) => s.name),
    };
  });
}

/** 名冊上的名字；規則裡抄的名字可能是舊的。 */
async function teacherNames(classroomId: number) {
  const teachers = await prisma.teacher.findMany({ where: { classroomId }, select: { id: true, name: true } });
  return new Map(teachers.map((t) => [t.id, t.name]));
}

async function slipState(book: Book, classroomId: number) {
  const [rows, names] = await Promise.all([
    prisma.daySettlement.findMany({
      where: { locationId: book.location.id },
      orderBy: { date: "asc" },
      include: { lockedBy: { select: { name: true } } },
    }),
    teacherNames(classroomId),
  ]);
  const locked = rows.map((row) => ({
    date: keyOf(row.date),
    lockedAt: row.lockedAt,
    lockedBy: row.lockedBy?.name ?? null,
    snapshot: snapshotOf(row.snapshot),
  }));
  const periods = await countedPeriods(book, classroomId, settledPeriods(locked.map((l) => l.snapshot)));

  // 每張鎖住的單，現在重算差多少（已經在別張補過的扣掉）。
  const lockedDates = new Set(locked.map((l) => l.date));
  const sessions = await sessionsOf(periods.filter((p) => lockedDates.has(p.date)));
  const dateById = new Map(periods.map((p) => [p.id, p.date]));
  const absorbed = locked.flatMap((l) => l.snapshot.adjustments);
  const diffs = locked.flatMap((l) =>
    owedDiffs(
      l.date,
      slipTotals(sessions.filter((s) => dateById.get(s.periodId) === l.date), names, l.snapshot.keeperTeacherId).pays,
      l.snapshot.pays,
      absorbed
    )
  );
  return { periods, locked, diffs, names };
}

const settledPeriods = (snapshots: SlipSnapshot[]) =>
  new Set(snapshots.flatMap((s) => s.sessions.filter((session) => session.taken).map((session) => session.periodId)));

/** 還沒鎖、但應該鎖的：第一次鎖單之後，有點過名的上課日。從沒鎖過就不催。 */
function overdueDates(periods: CountedPeriod[], lockedDates: string[]) {
  const first = [...lockedDates].sort()[0];
  if (!first) return [];
  const taken = new Set(periods.filter((p) => p.attendanceTakenAt).map((p) => p.date));
  return [...taken].filter((d) => d > first && !lockedDates.includes(d)).sort();
}

export async function getDaySettlement(locationId: number, actor: Actor, wanted?: string) {
  const { classroomId } = actor;
  const book = await openBook(locationId, actor);
  const { periods, locked, diffs, names } = await slipState(book, classroomId);

  const lockedDates = locked.map((l) => l.date);
  const days = [...new Set([...periods.map((p) => p.date), ...lockedDates])].sort();
  const takenDays = new Set(periods.filter((p) => p.attendanceTakenAt).map((p) => p.date));
  // 沒指定哪天：最近一個還沒鎖、點過名的；都鎖了就最後一張。
  const fallback = [...days].reverse().find((d) => takenDays.has(d) && !lockedDates.includes(d)) ?? days.at(-1) ?? null;
  const date = wanted ?? fallback;

  const base = {
    location: { id: book.location.id, name: book.location.name },
    keeper: { userId: book.config.ownerUserId, name: book.ownerName },
    days: days.map((d) => ({ date: d, locked: lockedDates.includes(d) })),
    overdue: overdueDates(periods, lockedDates),
    handovers: await handovers(book, classroomId),
  };
  if (!date || !days.includes(date)) {
    return { ...base, date, slip: null, nextDate: days.length > 0 ? null : await firstClassDay(book, classroomId) };
  }

  const lock = locked.find((l) => l.date === date);
  if (lock) {
    return {
      ...base,
      date,
      nextDate: null,
      slip: {
        ...lock.snapshot,
        lockedAt: lock.lockedAt,
        lockedBy: lock.lockedBy,
        /** 鎖住之後又變了、還沒補到別張單上的差額。 */
        changes: diffs.filter((d) => d.date === date),
      },
    };
  }

  const sessions = await withStudents(await sessionsOf(periods.filter((p) => p.date === date)), actor, date);
  return {
    ...base,
    date,
    nextDate: null,
    slip: {
      ...buildSnapshot(book, date, sessions, diffs, names),
      lockedAt: null as Date | null,
      lockedBy: null as string | null,
      changes: [] as SlipAdjustment[],
    },
  };
}

/** 這天現在的數字：畫面上看到的跟鎖住時存下來的是同一份。 */
function buildSnapshot(
  book: Book,
  date: string,
  sessions: SlipSession[],
  diffs: SlipAdjustment[],
  names: Map<number, string>
): SlipSnapshot {
  const totals = slipTotals(sessions, names, book.ownerTeacherId);
  const adjustments = diffs.filter((d) => d.date < date);
  return {
    version: 1,
    keeperName: book.ownerName,
    keeperTeacherId: book.ownerTeacherId,
    sessions,
    ...totals,
    adjustments,
    payTotal: payTotalOf(totals.pays, adjustments),
  };
}

export type DaySettlementView = Awaited<ReturnType<typeof getDaySettlement>>;

/** 起算之後第一個上課日（還沒開始用時，空畫面要說哪天會有第一張）。 */
async function firstClassDay(book: Book, classroomId: number) {
  const periods = await prisma.lessonPeriod.findMany({
    where: { startTime: { gt: new Date() }, lesson: { classroomId, locationId: book.location.id, endedAt: null } },
    orderBy: { startTime: "asc" },
    select: { startTime: true, lessonId: true },
    take: 200,
  });
  const first = periods.find((p) => toTaipeiDateKey(p.startTime) >= lessonStart(book.config, p.lessonId));
  return first ? toTaipeiDateKey(first.startTime) : null;
}

export interface SeenSlip {
  payTotal: number;
  pays: { teacherId: number; amount: number }[];
}

/**
 * 付完、鎖住。`seen` 是畫面上看到的總額和每個人的金額：跟現在算的不一樣就不鎖（有人剛改了點名），讓畫面重抓。
 * 先鎖分部那一列，兩個人同時按兩天的單也不會把同一筆差額補兩次。
 */
export async function lockDaySettlement(locationId: number, actor: Actor, date: string, seen: SeenSlip) {
  const book = await openBook(locationId, actor);
  await prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Location" WHERE id = ${locationId} FOR UPDATE`;
      const { periods, locked, diffs, names } = await slipState(book, actor.classroomId);
      if (locked.some((l) => l.date === date)) throw new ApiError(409, "ALREADY_LOCKED");
      const today = periods.filter((p) => p.date === date);
      if (!today.some((p) => p.attendanceTakenAt)) throw badRequest("NOTHING_TO_SETTLE");
      const sessions = await withStudents(await sessionsOf(today), actor, date);
      const snapshot = buildSnapshot(book, date, sessions, diffs, names);
      const now = payees(snapshot.pays, snapshot.adjustments);
      const same =
        snapshot.payTotal === seen.payTotal &&
        now.length === seen.pays.length &&
        now.every((p) => seen.pays.some((s) => s.teacherId === p.teacherId && s.amount === p.amount));
      if (!same) throw new ApiError(409, "SLIP_CHANGED");
      await tx.daySettlement.create({
        data: {
          locationId,
          date: dateOf(date),
          snapshot: snapshot as unknown as Prisma.InputJsonValue,
          lockedByUserId: actor.userId,
        },
      });
    },
    { timeout: 20_000, maxWait: 10_000 }
  );
  return { ok: true };
}

/** 解鎖重算。這天的差額已經在後面的單補過就不行——要先解那一張。 */
export async function unlockDaySettlement(locationId: number, actor: Actor, date: string) {
  await openBook(locationId, actor);
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Location" WHERE id = ${locationId} FOR UPDATE`;
    const rows = await tx.daySettlement.findMany({ where: { locationId } });
    const row = rows.find((r) => keyOf(r.date) === date);
    if (!row) throw notFound("Settlement");
    if (rows.some((r) => snapshotOf(r.snapshot).adjustments.some((a) => a.date === date))) {
      throw new ApiError(409, "ADJUSTED_LATER");
    }
    await tx.daySettlement.delete({ where: { id: row.id } });
  });
  return { ok: true };
}

export interface Handover {
  kind: "card" | "dropIn" | "enrollment";
  id: number;
  studentId: number;
  studentName: string;
  what: string;
  amount: number;
  /** 收到錢的台北日期。 */
  date: string;
  collector: string | null;
  /** 另一個分部的帳主收的課卡：照規則算他的，除非按了「算這裡的」。 */
  otherKeeper: boolean;
  /** 已經交給帳主的那天（台北日期）；null = 還沒交。只留最近 `UNDO_DAYS` 天的，按錯了可以改回來。 */
  receivedOn: string | null;
}

const UNDO_DAYS = 14;

/**
 * 別人幫忙收的錢：還沒交給帳主的（起算之後的全部，不只這一天），加上最近剛收到的。
 * 單堂、整期看課在哪個分部；課卡看第一次用在哪裡，還沒用過就看學生最近在哪裡上課。
 */
async function handovers(book: Book, classroomId: number): Promise<Handover[]> {
  const { config, location } = book;
  const start = parseTaipeiDateRange(config.startDate).start;
  const notWithKeeper = {
    isPaid: true,
    paidAt: { gte: start },
    OR: [
      { handedToUserId: null, paidByUserId: null },
      { handedToUserId: null, paidByUserId: { not: config.ownerUserId } },
      { handedToUserId: config.ownerUserId, handedAt: { gte: new Date(Date.now() - UNDO_DAYS * 86_400_000) } },
    ],
  };
  const receivedOn = (row: { handedAt: Date | null }) => (row.handedAt ? toTaipeiDateKey(row.handedAt) : null);
  const paidBy = { select: { name: true } } as const;
  const student = { select: { id: true, name: true } } as const;
  const usedAt = { select: { lessonPeriod: { select: { lesson: { select: { id: true, locationId: true } } } } } } as const;
  const atLocation = { lessonPeriod: { lesson: { locationId: { not: null } } } };

  const [dropIns, enrollments, cards, keepers] = await Promise.all([
    prisma.dropInCharge.findMany({
      where: { ...notWithKeeper, amount: { gt: 0 }, attendanceRecord: { lessonPeriod: { lesson: { classroomId, locationId: location.id } } } },
      select: {
        id: true,
        amount: true,
        optionName: true,
        paidAt: true,
        handedAt: true,
        paidBy,
        attendanceRecord: { select: { student, lessonPeriod: { select: { startTime: true, lesson: { select: { id: true, name: true } } } } } },
      },
    }),
    prisma.lessonEnrollment.findMany({
      where: { ...notWithKeeper, price: { gt: 0 }, lesson: { classroomId, locationId: location.id } },
      select: { id: true, price: true, paidAt: true, handedAt: true, paidBy, student, lesson: { select: { id: true, name: true } } },
    }),
    prisma.studentCard.findMany({
      where: { ...notWithKeeper, origin: "PURCHASE", finalPrice: { gt: 0 }, student: { classroomId } },
      select: {
        id: true,
        finalPrice: true,
        serialNumber: true,
        paidAt: true,
        handedAt: true,
        paidByUserId: true,
        paidBy,
        card: { select: { name: true } },
        student: {
          select: {
            id: true,
            name: true,
            attendanceRecords: { ...usedAt, where: atLocation, orderBy: { lessonPeriod: { startTime: "desc" } }, take: 1 },
          },
        },
        attendanceRecords: { ...usedAt, where: atLocation, orderBy: { lessonPeriod: { startTime: "asc" } }, take: 1 },
      },
    }),
    keeperIds(classroomId),
  ]);

  const counted = (lessonId: number, date: string) => date >= lessonStart(config, lessonId);
  const rows: Handover[] = [];
  for (const d of dropIns) {
    const { lessonPeriod, student } = d.attendanceRecord;
    if (!counted(lessonPeriod.lesson.id, toTaipeiDateKey(lessonPeriod.startTime))) continue;
    rows.push({
      kind: "dropIn",
      id: d.id,
      studentId: student.id,
      studentName: student.name,
      what: `${lessonPeriod.lesson.name.trim()} ${dropInLabel(d.optionName)}`,
      amount: d.amount,
      date: toTaipeiDateKey(d.paidAt!),
      collector: d.paidBy?.name ?? null,
      otherKeeper: false,
      receivedOn: receivedOn(d),
    });
  }
  for (const e of enrollments) {
    const date = toTaipeiDateKey(e.paidAt!);
    if (!counted(e.lesson.id, date)) continue;
    rows.push({
      kind: "enrollment",
      id: e.id,
      studentId: e.student.id,
      studentName: e.student.name,
      what: `${e.lesson.name.trim()} 整期`,
      amount: e.price,
      date,
      collector: e.paidBy?.name ?? null,
      otherKeeper: false,
      receivedOn: receivedOn(e),
    });
  }
  for (const c of cards) {
    const otherKeeper = c.paidByUserId !== null && keepers.includes(c.paidByUserId);
    // 別的帳主收的卡，要真的在這裡用過才列；一般代收的還沒用就看學生平常在哪上課。
    const used = c.attendanceRecords[0] ?? (otherKeeper ? undefined : c.student.attendanceRecords[0]);
    const lesson = used?.lessonPeriod.lesson;
    const date = toTaipeiDateKey(c.paidAt!);
    if (!lesson || lesson.locationId !== location.id || !counted(lesson.id, date)) continue;
    rows.push({
      kind: "card",
      id: c.id,
      studentId: c.student.id,
      studentName: c.student.name,
      what: `${c.card.name} ${formatCardSerial(c.serialNumber)}`,
      amount: c.finalPrice,
      date,
      collector: c.paidBy?.name ?? null,
      otherKeeper,
      receivedOn: receivedOn(c),
    });
  }
  return rows.sort((a, b) => (a.date === b.date ? a.id - b.id : a.date < b.date ? -1 : 1));
}

/**
 * 今天頁、點名完成頁要不要放結算單的入口：這個人能看的每個分部，今天有沒有課、哪幾天該鎖沒鎖。
 */
export async function settlementReminders({ classroomId, userId, role }: Actor) {
  const locations = await prisma.location.findMany({
    where: { classroomId, archivedAt: null },
    select: { id: true, name: true, book: true },
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
  });
  const open = locations.flatMap((location) => {
    const config: LocationBookConfig | null = parseLocationBook(location.book);
    return config && (isAdminRole(role) || config.ownerUserId === userId) ? [{ location, config }] : [];
  });
  const today = toTaipeiDateKey(new Date());
  return Promise.all(
    open.map(async ({ location, config }) => {
      const book = { location, config, ownerName: "", ownerTeacherId: null };
      const locked = await prisma.daySettlement.findMany({ where: { locationId: location.id }, select: { date: true, snapshot: true } });
      const periods = await countedPeriods(book, classroomId, settledPeriods(locked.map((l) => snapshotOf(l.snapshot))));
      const lockedDates = locked.map((l) => keyOf(l.date));
      return {
        locationId: location.id,
        locationName: location.name,
        isKeeper: config.ownerUserId === userId,
        /** 今天有課而且還沒鎖。 */
        today: periods.some((p) => p.date === today) && !lockedDates.includes(today) ? today : null,
        overdue: overdueDates(periods, lockedDates),
        /** 鎖過至少一張——還沒開始用的分部，今天頁不提醒。 */
        inUse: lockedDates.length > 0,
      };
    })
  );
}
