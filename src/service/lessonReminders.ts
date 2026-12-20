import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { toTaipeiTime } from "@/lib/taipei-date";
import { notifyMembers } from "@/service/push";
import { sendCheckoutDigests } from "@/service/checkout";
import { sendUsualLessonReminders } from "@/service/usualLessons";

/**
 * 「我的課」的排程提醒（每 5 分鐘由 /api/cron/lesson-reminders 叫一次）：
 * - 平常有課、今天還沒開：開課前 1 小時（src/service/usualLessons.ts）。
 * - 上課前：時段開始前 LESSON_START_LEAD_MINUTES 分鐘內發一次。
 * - 該點名了：時段結束 ATTENDANCE_DUE_AFTER_MINUTES 分鐘後還沒點名（attendanceTakenAt）發一次。
 *
 * 只發給這堂課的老師＋小幫手（Teacher.userId 連著帳號、還是教室成員的），不發給其他管理員。
 * 每個時段各只發一次：先用 updateMany 把 *SentAt 從 null 搶成 now，搶到的才發——
 * 排程重送或兩輪重疊時不會重複推。發的時候沒人收（沒老師、都關掉了）也算發過。
 */
export const LESSON_START_LEAD_MINUTES = 30;
export const ATTENDANCE_DUE_AFTER_MINUTES = 15;
/**
 * 下課多久之後就不再補發「該點名了」：上線當下、或排程停過一陣子，
 * 不要對一堆早就過去的時段補推。
 */
export const ATTENDANCE_DUE_GIVE_UP_HOURS = 3;

const MINUTE_MS = 60 * 1000;

const periodSelect = {
  id: true,
  startTime: true,
  endTime: true,
  lesson: {
    select: {
      id: true,
      name: true,
      classroomId: true,
      location: { select: { name: true } },
      teachers: { select: { teacher: { select: { userId: true } } } },
      assistants: { select: { teacher: { select: { userId: true } } } },
    },
  },
} satisfies Prisma.LessonPeriodSelect;

type ReminderPeriod = Prisma.LessonPeriodGetPayload<{ select: typeof periodSelect }>;

/** 課程還在進行（沒有被手動結束）、教室沒封存。 */
const liveLesson: Prisma.LessonWhereInput = {
  endedAt: null,
  classroom: { deletedAt: null },
};

function staffUserIds(period: ReminderPeriod): number[] {
  const ids = [...period.lesson.teachers, ...period.lesson.assistants]
    .map((t) => t.teacher.userId)
    .filter((id): id is number => id !== null);
  return [...new Set(ids)];
}

const timeRange = (p: { startTime: Date; endTime: Date }) =>
  `${toTaipeiTime(p.startTime)}–${toTaipeiTime(p.endTime)}`;

/** 預計會來的人數：預計會來（PeriodBooking）＋整期學生，扣掉這堂請假的。 */
async function expectedCount(period: ReminderPeriod): Promise<number> {
  const [bookings, enrollments, leaves] = await Promise.all([
    prisma.periodBooking.findMany({ where: { lessonPeriodId: period.id }, select: { studentId: true } }),
    prisma.lessonEnrollment.findMany({ where: { lessonId: period.lesson.id }, select: { studentId: true } }),
    prisma.periodLeave.findMany({
      where: { lessonPeriodId: period.id },
      select: { enrollment: { select: { studentId: true } } },
    }),
  ]);
  const onLeave = new Set(leaves.map((l) => l.enrollment.studentId));
  const coming = new Set(
    [...bookings, ...enrollments].map((r) => r.studentId).filter((id) => !onLeave.has(id))
  );
  return coming.size;
}

/** 搶下這個時段的提醒：回傳 true = 這一輪由我發。 */
async function claim(
  periodId: number,
  field: "startReminderSentAt" | "attendanceReminderSentAt",
  now: Date
) {
  const { count } = await prisma.lessonPeriod.updateMany({
    where: { id: periodId, [field]: null },
    data: { [field]: now },
  });
  return count === 1;
}

export async function sendLessonStartReminders(now: Date): Promise<number> {
  const periods = await prisma.lessonPeriod.findMany({
    where: {
      startReminderSentAt: null,
      startTime: { gt: now, lte: new Date(now.getTime() + LESSON_START_LEAD_MINUTES * MINUTE_MS) },
      lesson: liveLesson,
    },
    select: periodSelect,
  });

  let sent = 0;
  for (const period of periods) {
    if (!(await claim(period.id, "startReminderSentAt", now))) continue;
    const expected = await expectedCount(period);
    const parts = [
      timeRange(period),
      period.lesson.location?.name,
      expected > 0 ? `預計 ${expected} 人` : null,
    ].filter(Boolean);
    await notifyMembers(period.lesson.classroomId, staffUserIds(period), {
      type: "LESSON_START",
      title: `快上課了：${period.lesson.name}`,
      body: parts.join(" · "),
      path: `/lessons/${period.lesson.id}/periods/${period.id}/check`,
    });
    sent++;
  }
  return sent;
}

export async function sendAttendanceDueReminders(now: Date): Promise<number> {
  const periods = await prisma.lessonPeriod.findMany({
    where: {
      attendanceTakenAt: null,
      attendanceReminderSentAt: null,
      endTime: {
        lte: new Date(now.getTime() - ATTENDANCE_DUE_AFTER_MINUTES * MINUTE_MS),
        gt: new Date(now.getTime() - ATTENDANCE_DUE_GIVE_UP_HOURS * 60 * MINUTE_MS),
      },
      lesson: liveLesson,
    },
    select: periodSelect,
  });

  let sent = 0;
  for (const period of periods) {
    if (!(await claim(period.id, "attendanceReminderSentAt", now))) continue;
    const selfCheckedIn = await prisma.attendanceRecord.count({
      where: { lessonPeriodId: period.id, source: "STUDENT" },
    });
    await notifyMembers(period.lesson.classroomId, staffUserIds(period), {
      type: "ATTENDANCE_DUE",
      title: `還沒點名：${period.lesson.name}`,
      body:
        `${timeRange(period)} 已經下課` +
        (selfCheckedIn > 0 ? `，${selfCheckedIn} 人自助簽到了` : ""),
      path: `/lessons/${period.lesson.id}/periods/${period.id}/check`,
    });
    sent++;
  }
  return sent;
}

export async function sendLessonReminders(now: Date) {
  const [lessonStart, attendanceDue, checkout, usualUnopened] = await Promise.all([
    sendLessonStartReminders(now),
    sendAttendanceDueReminders(now),
    sendCheckoutDigests(now),
    sendUsualLessonReminders(now),
  ]);
  return { lessonStart, attendanceDue, checkout, usualUnopened };
}
