import prisma from "@/lib/prisma";
import { toTaipeiTime } from "@/lib/taipei-date";
import { pushToStudentApps, type StudentPush } from "@/service/studentPush";

/** 上課前多久提醒學生。 */
export const STUDENT_REMINDER_LEAD_MINUTES = 60;
/** 最近幾堂（點過名的）來過這門課，就當作平常會來的人。 */
export const REGULAR_RECENT_PERIODS = 2;

/** 登記會來的人：預計會來（PeriodBooking）＋整期學生，扣掉這堂請假的。 */
export async function expectedStudentIds(period: { id: number; lessonId: number }): Promise<Set<number>> {
  const [bookings, enrollments, leaves] = await Promise.all([
    prisma.periodBooking.findMany({ where: { lessonPeriodId: period.id }, select: { studentId: true } }),
    prisma.lessonEnrollment.findMany({ where: { lessonId: period.lessonId }, select: { studentId: true } }),
    prisma.periodLeave.findMany({
      where: { lessonPeriodId: period.id },
      select: { enrollment: { select: { studentId: true } } },
    }),
  ]);
  const onLeave = new Set(leaves.map((l) => l.enrollment.studentId));
  return new Set([...bookings, ...enrollments].map((r) => r.studentId).filter((id) => !onLeave.has(id)));
}

/** 該提醒的學生：登記會來的＋最近兩堂來過的，扣掉請假的和已經簽到的。 */
async function studentIdsToRemind(period: { id: number; lessonId: number; startTime: Date }): Promise<number[]> {
  const recent = await prisma.lessonPeriod.findMany({
    where: { lessonId: period.lessonId, startTime: { lt: period.startTime }, attendanceTakenAt: { not: null } },
    orderBy: { startTime: "desc" },
    take: REGULAR_RECENT_PERIODS,
    select: { id: true },
  });
  const [expected, regulars, leaves, checkedIn] = await Promise.all([
    expectedStudentIds(period),
    prisma.attendanceRecord.findMany({
      where: { lessonPeriodId: { in: recent.map((p) => p.id) } },
      select: { studentId: true },
    }),
    prisma.periodLeave.findMany({
      where: { lessonPeriodId: period.id },
      select: { enrollment: { select: { studentId: true } } },
    }),
    prisma.attendanceRecord.findMany({ where: { lessonPeriodId: period.id }, select: { studentId: true } }),
  ]);
  const skip = new Set([...leaves.map((l) => l.enrollment.studentId), ...checkedIn.map((r) => r.studentId)]);
  return [...new Set([...expected, ...regulars.map((r) => r.studentId)])].filter((id) => !skip.has(id));
}

/**
 * 學生的上課提醒，**只走 App 推播**：沒裝 App 的人不發，不花 LINE 的推播額度（2026-12-23 使用者決定）。
 * 跟老師的提醒同一個排程、同樣每個時段只發一次（先搶 studentReminderSentAt 才發）。
 */
export async function sendStudentLessonReminders(now: Date): Promise<number> {
  const periods = await prisma.lessonPeriod.findMany({
    where: {
      studentReminderSentAt: null,
      attendanceTakenAt: null,
      startTime: { gt: now, lte: new Date(now.getTime() + STUDENT_REMINDER_LEAD_MINUTES * 60 * 1000) },
      lesson: { endedAt: null, classroom: { deletedAt: null } },
    },
    select: {
      id: true,
      lessonId: true,
      startTime: true,
      endTime: true,
      lesson: { select: { name: true, classroomId: true, location: { select: { name: true } } } },
    },
  });

  let sent = 0;
  for (const period of periods) {
    const { count } = await prisma.lessonPeriod.updateMany({
      where: { id: period.id, studentReminderSentAt: null },
      data: { studentReminderSentAt: now },
    });
    if (count !== 1) continue;

    const students = await prisma.student.findMany({
      where: {
        id: { in: await studentIdsToRemind(period) },
        classroomId: period.lesson.classroomId,
        archivedAt: null,
        lineUserId: { not: null },
      },
      select: { id: true, name: true, lineUserId: true },
      orderBy: { id: "asc" },
    });
    const byLine = new Map<string, { id: number; names: string[] }>();
    for (const s of students) {
      const entry = byLine.get(s.lineUserId!);
      if (entry) entry.names.push(s.name);
      else byLine.set(s.lineUserId!, { id: s.id, names: [s.name] });
    }

    const pushes: StudentPush[] = [...byLine].map(([lineUserId, { id, names }]) => ({
      lineUserId,
      studentId: id,
      title: `等一下上課：${period.lesson.name}`,
      body: [
        `${toTaipeiTime(period.startTime)}–${toTaipeiTime(period.endTime)}`,
        period.lesson.location?.name,
        // 一個 LINE 綁了好幾位學生（家長）：講清楚是誰的課
        names.length > 1 ? names.join("、") : null,
        "到教室後點這裡簽到",
      ]
        .filter(Boolean)
        .join(" · "),
      path: "/liff/checkin",
    }));
    sent += (await pushToStudentApps(pushes)).size;
  }
  return sent;
}
