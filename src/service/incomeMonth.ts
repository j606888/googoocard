import prisma from "@/lib/prisma";
import { asHeldNow, cardHolderSelect } from "@/lib/cardHolder";
import { cardRootsOf } from "@/lib/cardOrigin";
import { formatCardSerial } from "@/lib/cardSerial";
import { danceStyleSummarySelect } from "@/lib/danceStyles";
import { periodRevenue } from "@/lib/income";
import { parseLocationBook } from "@/lib/locationBookSchema";
import { locationSummarySelect, type LocationSummary } from "@/lib/locations";
import { computeSplit, parseRevenueSplit } from "@/lib/revenueSplit";
import { canReceiveFor } from "@/service/cardHandover";
import { parseTaipeiMonthRange, toTaipeiDateKey, toTaipeiMonthKey, toTaipeiTime } from "@/lib/taipei-date";
import { enrollmentCoversIndex, termPerSession } from "@/lib/termEnrollment";

const payerSelect = { isPaid: true, paidByUserId: true, paidBy: { select: { name: true } } } as const;
type Payer = { isPaid: boolean; paidByUserId: number | null; paidBy: { name: string } | null };

export type PayKind = "card" | "dropIn" | "term" | "none";

/**
 * 收入頁整個月的資料，一次給齊：每一堂（收入、分潤、每個學生多少錢）＋ 這個月賣的課卡。
 *
 * 「哪個分部的錢歸誰」看分部帳的設定（`Location.book.ownerUserId`）：
 * - 上這個分部的課、錢卻不是那個人收的 → 學生帶 `flag`（「Sean 收」「還沒付款」）。
 * - 課卡：那個人收的算他的分部；其他人收的是代收（`onBehalf`），歸這張卡上課的分部，
 *   還沒上過課就看學生最近上課的分部，都沒有是 null。
 * 沒開帳的分部不標——還不知道錢該在誰那裡。
 */
export async function getIncomeMonth(classroomId: number, userId: number, role: string, month: string) {
  const { start, end } = parseTaipeiMonthRange(month);

  const [locations, me, periods, purchases, firstPeriod, firstCard] = await Promise.all([
    prisma.location.findMany({
      where: { classroomId },
      select: { ...locationSummarySelect, book: true },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.teacher.findFirst({ where: { classroomId, userId }, select: { id: true } }),
    prisma.lessonPeriod.findMany({
      where: { lesson: { classroomId }, startTime: { gte: start, lt: end } },
      orderBy: [{ startTime: "asc" }, { id: "asc" }],
      select: {
        id: true,
        startTime: true,
        attendanceTakenAt: true,
        lesson: {
          select: {
            id: true,
            name: true,
            revenueSplit: true,
            danceStyle: { select: danceStyleSummarySelect },
            location: { select: locationSummarySelect },
          },
        },
        attendanceRecords: {
          orderBy: { id: "asc" },
          select: {
            studentId: true,
            sessionsUsed: true,
            enrollmentId: true,
            student: { select: { name: true } },
            studentCard: { select: { id: true, finalPrice: true, totalSessions: true } },
            dropInCharge: { select: { amount: true, ...payerSelect } },
          },
        },
      },
    }),
    prisma.studentCard.findMany({
      where: { student: { classroomId }, origin: "PURCHASE", createdAt: { gte: start, lt: end } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        createdAt: true,
        finalPrice: true,
        serialNumber: true,
        ...cardHolderSelect,
        card: { select: { name: true } },
        student: {
          select: {
            id: true,
            name: true,
            attendanceRecords: {
              orderBy: { lessonPeriod: { startTime: "desc" } },
              where: { lessonPeriod: { lesson: { locationId: { not: null } } } },
              take: 1,
              select: { lessonPeriod: { select: { lesson: { select: { location: { select: locationSummarySelect } } } } } },
            },
          },
        },
        attendanceRecords: {
          orderBy: { lessonPeriod: { startTime: "asc" } },
          where: { lessonPeriod: { lesson: { locationId: { not: null } } } },
          take: 1,
          select: { lessonPeriod: { select: { lesson: { select: { location: { select: locationSummarySelect } } } } } },
        },
      },
    }),
    prisma.lessonPeriod.findFirst({
      where: { lesson: { classroomId }, attendanceTakenAt: { not: null } },
      orderBy: { startTime: "asc" },
      select: { startTime: true },
    }),
    prisma.studentCard.findFirst({
      where: { student: { classroomId }, origin: "PURCHASE" },
      orderBy: { createdAt: "asc" },
      select: { createdAt: true },
    }),
  ]);

  // ---- 哪個分部的錢歸誰 ----
  const owners = locations.flatMap((l) => {
    const book = parseLocationBook(l.book);
    return book ? [{ userId: book.ownerUserId, location: { id: l.id, name: l.name } as LocationSummary }] : [];
  });
  const users = await prisma.user.findMany({
    where: { id: { in: owners.map((o) => o.userId) } },
    select: { id: true, name: true },
  });
  const keepers = owners.map((o) => ({ ...o, name: users.find((u) => u.id === o.userId)?.name ?? "" }));
  const keeperOf = new Map(keepers.map((k) => [k.location.id, k.userId]));

  const flagFor = (payers: Payer[], keeperId: number | undefined): string | null => {
    const unpaid = payers.find((p) => !p.isPaid);
    if (unpaid) return "還沒付款";
    if (keeperId === undefined) return null;
    const other = payers.find((p) => p.paidByUserId !== keeperId);
    return other ? (other.paidBy ? `${other.paidBy.name} 收` : "沒記收款人") : null;
  };

  // ---- 這個月用到的卡當初是誰收的；整期報名 ----
  const taken = periods.filter((p) => p.attendanceTakenAt);
  const lessonIds = [...new Set(taken.map((p) => p.lesson.id))];
  const [allCards, termLessons] = await Promise.all([
    prisma.studentCard.findMany({
      where: { student: { classroomId } },
      select: {
        id: true,
        origin: true,
        ...cardHolderSelect,
        convertedFrom: { select: { id: true } },
        transferredFrom: { select: { id: true } },
      },
    }),
    prisma.lesson.findMany({
      where: { id: { in: lessonIds }, enrollments: { some: {} } },
      select: {
        id: true,
        periods: { orderBy: [{ startTime: "asc" }, { id: "asc" }], select: { id: true } },
        enrollments: {
          orderBy: { id: "asc" },
          select: { studentId: true, price: true, sessions: true, ...payerSelect, student: { select: { name: true } } },
        },
      },
    }),
  ]);
  const rootsOf = cardRootsOf(allCards.map(asHeldNow));
  const termByLesson = new Map(termLessons.map((l) => [l.id, l]));

  const lessons = periods.map((period) => {
    const { lesson } = period;
    const base = {
      periodId: period.id,
      lessonId: lesson.id,
      lessonName: lesson.name.trim(),
      danceStyle: lesson.danceStyle,
      location: lesson.location,
      date: toTaipeiDateKey(period.startTime),
      time: toTaipeiTime(period.startTime),
    };
    // 還沒點名：學生自助簽到在老師定案前不算收入。
    if (!period.attendanceTakenAt) {
      return { ...base, taken: false, attendeeCount: 0, revenue: 0, students: [], split: null };
    }

    const keeperId = lesson.location ? keeperOf.get(lesson.location.id) : undefined;
    const term = termByLesson.get(lesson.id);
    const index = term?.periods.findIndex((p) => p.id === period.id) ?? -1;
    // 這堂已經用課卡或單堂付了的人，整期讓出這一份（同 termShareForPeriod）。
    const paidOtherwise = new Set(
      period.attendanceRecords.filter((r) => r.studentCard || r.dropInCharge).map((r) => r.studentId)
    );
    const covering = (term?.enrollments ?? []).filter(
      (e) => enrollmentCoversIndex(index, e) && !paidOtherwise.has(e.studentId)
    );
    const coveringByStudent = new Map(covering.map((e) => [e.studentId, e]));
    const present = new Set(period.attendanceRecords.map((r) => r.studentId));

    const termRow = (e: (typeof covering)[number]) => ({
      studentId: e.studentId,
      name: e.student.name,
      kind: "term" as PayKind,
      amount: termPerSession(e.price, e.sessions),
      present: present.has(e.studentId),
      flag: e.price > 0 ? flagFor([e], keeperId) : null,
    });
    const students = [
      ...period.attendanceRecords.map((record) => {
        const enrollment = coveringByStudent.get(record.studentId);
        if (enrollment) return termRow(enrollment);
        const amount = periodRevenue([record]);
        const payers: Payer[] = record.dropInCharge
          ? [record.dropInCharge]
          : record.studentCard
            ? rootsOf(record.studentCard.id)
            : [];
        const kind: PayKind = record.dropInCharge ? "dropIn" : record.studentCard ? "card" : record.enrollmentId ? "term" : "none";
        return {
          studentId: record.studentId,
          name: record.student.name,
          kind,
          amount,
          present: true,
          flag: amount > 0 ? flagFor(payers, keeperId) : null,
        };
      }),
      ...covering.filter((e) => !present.has(e.studentId)).map(termRow),
    ];
    const revenue = students.reduce((sum, s) => sum + s.amount, 0);
    const split = parseRevenueSplit(lesson.revenueSplit);
    return {
      ...base,
      taken: true,
      attendeeCount: period.attendanceRecords.length,
      revenue,
      students,
      split: split && computeSplit(revenue, split),
    };
  });

  const cards = purchases.map((card) => {
    const holderId = asHeldNow(card).paidByUserId;
    const own = card.isPaid ? keepers.filter((k) => k.userId === holderId) : [];
    const used =
      (card.attendanceRecords[0] ?? card.student.attendanceRecords[0])?.lessonPeriod.lesson.location ?? null;
    const location = own.length > 0 ? (own.find((k) => k.location.id === used?.id) ?? own[0]).location : used;
    return {
      id: card.id,
      date: toTaipeiDateKey(card.createdAt),
      studentId: card.student.id,
      studentName: card.student.name,
      cardName: card.card.name,
      serial: formatCardSerial(card.serialNumber),
      finalPrice: card.finalPrice,
      isPaid: card.isPaid,
      receiverId: card.isPaid ? card.paidByUserId : null,
      receiver: card.isPaid ? (card.paidBy?.name ?? null) : null,
      /** 代收的錢後來交給了誰。 */
      handedTo: card.handedTo && card.handedAt ? { userId: card.handedToUserId!, name: card.handedTo.name, date: toTaipeiDateKey(card.handedAt) } : null,
      location,
      /** 錢還在別人手上（收的人不是任何分部的帳主、也還沒交出來）：要轉交給 `location`。 */
      onBehalf: card.isPaid && card.finalPrice > 0 && keepers.length > 0 && own.length === 0,
    };
  });

  const firsts = [firstPeriod?.startTime, firstCard?.createdAt].flatMap((d) => (d ? [toTaipeiMonthKey(d)] : []));
  return {
    month,
    /** 有資料的第一個月，月份往前切到這裡為止。 */
    firstMonth: firsts.sort()[0] ?? month,
    myTeacherId: me?.id ?? null,
    keepers: keepers.map((k) => ({ locationId: k.location.id, locationName: k.location.name, userId: k.userId, name: k.name })),
    /** 登入的人可以替誰按「收到了」；空的＝不能按。 */
    canReceiveFor: canReceiveFor([...new Set(keepers.map((k) => k.userId))], userId, role),
    lessons,
    cards,
  };
}

export type IncomeMonth = Awaited<ReturnType<typeof getIncomeMonth>>;
