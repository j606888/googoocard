import prisma from "@/lib/prisma";
import { badRequest, notFound } from "@/lib/apiError";
import { formatMoney } from "@/lib/money";
import { enrollmentCoversIndex } from "@/lib/termEnrollment";
import { notifyClassroom } from "@/service/push";
import { enrollmentsCoveringPeriod, orderedPeriods, registerEnrollment, returningPrice } from "@/service/termEnrollment";

/**
 * 學生自己在 LINE／App 的「課表」上做的事：
 *   - 沒報整期的堂：「我會去」↔ 取消（`PeriodBooking`，跟老師登記的「預計會來」同一張表）
 *   - 報了整期的堂：「請假」↔ 取消（`PeriodLeave`）
 *   - 開放線上報名的課：自己報整期（未付款，老師確認收款）
 * 只有還沒開始、還沒點名、課沒被結束的堂能改。只是讓老師知道，不扣卡、不影響收入，也不推播老師。
 */

/** `none` 還沒說／`booked` 會去／`term` 整期，預設會到／`leave` 整期，請假了。 */
export type StudentPlan = "none" | "booked" | "term" | "leave";

type Actor = { id: number; classroomId: number; name: string };

/** 課表上每一堂這位學生的狀態；不能改的堂（過了、點過名）不在裡面。 */
export async function studentPlans(
  studentId: number,
  periods: { id: number; lessonId: number; startTime: Date; attendanceTakenAt: Date | null }[],
  now = new Date()
): Promise<Map<number, StudentPlan>> {
  const open = periods.filter((p) => p.startTime > now && p.attendanceTakenAt === null);
  if (open.length === 0) return new Map();
  const [bookings, enrollments] = await Promise.all([
    prisma.periodBooking.findMany({
      where: { studentId, lessonPeriodId: { in: open.map((p) => p.id) } },
      select: { lessonPeriodId: true },
    }),
    prisma.lessonEnrollment.findMany({
      where: { studentId, lessonId: { in: [...new Set(open.map((p) => p.lessonId))] } },
      select: { lessonId: true, sessions: true, leaves: { select: { lessonPeriodId: true } } },
    }),
  ]);
  const booked = new Set(bookings.map((b) => b.lessonPeriodId));
  const covered = new Set<number>();
  const onLeave = new Set(enrollments.flatMap((e) => e.leaves.map((l) => l.lessonPeriodId)));
  for (const e of enrollments) {
    (await orderedPeriods(prisma, e.lessonId)).forEach((p, index) => {
      if (enrollmentCoversIndex(index, e)) covered.add(p.id);
    });
  }
  return new Map(
    open.map((p) => [
      p.id,
      covered.has(p.id) ? (onLeave.has(p.id) ? "leave" : "term") : booked.has(p.id) ? "booked" : "none",
    ])
  );
}

/** 按「我會去／不去了」或「請假／取消請假」：整期學生改請假，其他人改預計會來。 */
export async function setStudentPlan(student: Actor, periodId: number, coming: boolean): Promise<StudentPlan> {
  const period = await prisma.lessonPeriod.findFirst({
    where: { id: periodId, lesson: { classroomId: student.classroomId } },
    select: { id: true, lessonId: true, startTime: true, attendanceTakenAt: true, lesson: { select: { endedAt: true } } },
  });
  if (!period) throw notFound("Lesson period");
  if (period.attendanceTakenAt || period.lesson.endedAt || period.startTime <= new Date()) {
    throw badRequest("PERIOD_NOT_OPEN", "This period can no longer be changed");
  }
  const key = { lessonPeriodId: periodId, studentId: student.id };
  const enrollment = (await enrollmentsCoveringPeriod(prisma, period.lessonId, periodId)).get(student.id);

  if (enrollment) {
    const leave = { enrollmentId: enrollment.id, lessonPeriodId: periodId };
    if (coming) {
      await prisma.periodLeave.deleteMany({ where: leave });
      return "term";
    }
    await prisma.periodLeave.upsert({
      where: { enrollmentId_lessonPeriodId: leave },
      update: {},
      create: { ...leave, source: "STUDENT" },
    });
    return "leave";
  }
  if (coming) {
    await prisma.periodBooking.upsert({
      where: { lessonPeriodId_studentId: key },
      update: {},
      create: { ...key, source: "STUDENT" },
    });
    return "booked";
  }
  await prisma.periodBooking.deleteMany({ where: key });
  return "none";
}

/**
 * 這些課裡學生可以自己報整期的：老師開放了、還沒報、第一堂還沒開始（沒有插班）。
 * 價錢跟老師按「續報」一樣：上一期報過的沿用他的個別價，其他人照定價。
 */
export async function selfEnrollOffers(studentId: number, lessonIds: number[]) {
  const lessons = await prisma.lesson.findMany({
    where: {
      id: { in: lessonIds },
      termSelfEnroll: true,
      endedAt: null,
      termPrice: { not: null },
      termSessions: { not: null },
      enrollments: { none: { studentId } },
      periods: { none: { OR: [{ attendanceTakenAt: { not: null } }, { startTime: { lte: new Date() } }] } },
    },
    select: { id: true, name: true, classroomId: true, termPrice: true, termSessions: true },
    orderBy: { id: "asc" },
  });
  return Promise.all(
    lessons.map(async (l) => ({
      lessonId: l.id,
      lessonName: l.name,
      price: (await returningPrice(l.id, l.classroomId, studentId)) ?? l.termPrice!,
      sessions: l.termSessions!,
    }))
  );
}

/** 學生自己報整期：未付款，出現在老師的「待確認收款」並推播。 */
export async function selfEnroll(student: Actor, lessonId: number) {
  const lesson = await prisma.lesson.findFirst({
    where: { id: lessonId, classroomId: student.classroomId },
    select: { id: true },
  });
  if (!lesson) throw notFound("Lesson");
  const [offer] = await selfEnrollOffers(student.id, [lessonId]);
  if (!offer) throw badRequest("TERM_NOT_OPEN", "This lesson is not open for self enrollment");
  const enrollment = await registerEnrollment({
    lessonId,
    classroomId: student.classroomId,
    userId: null,
    source: "STUDENT",
    input: { studentId: student.id, price: offer.price, isPaid: false },
  });
  await notifyClassroom(
    student.classroomId,
    {
      type: "CHECKOUT",
      title: "待確認收款",
      body: `${student.name} 自己報名了「${offer.lessonName}」整期，NT$${formatMoney(offer.price)}`,
      path: `/students/${student.id}`,
    },
    { lessonId, studentId: student.id }
  );
  return { enrollmentId: enrollment.id, price: offer.price, sessions: offer.sessions };
}
