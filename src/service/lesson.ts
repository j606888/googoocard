import prisma from "@/lib/prisma";
import { endOfDay, isSameDay } from "date-fns";
import { deriveLessonStatus } from "@/lib/lessonKind";
import { refreshNeedsRenewalForLesson } from "@/service/studentTag";
import { ApiError } from "@/lib/apiError";
import { exceedsTermSessions } from "@/lib/termEnrollment";

type SummarizablePeriod = {
  id: number;
  startTime: Date | string;
  endTime: Date | string;
  attendanceTakenAt: Date | string | null;
};

export interface LessonPeriodSummary {
  totalPeriods: number;
  attendedCount: number;
  allAttendanceChecked: boolean;
  /** Earliest period starting strictly after `now` — the informational "next class" date. */
  nextSessionDate: Date | null;
  nextSessionPeriodId: number | null;
  /** How many periods are due (start <= end of today) but not yet checked — drives the ⚠️. */
  dueForAttendanceCount: number;
  /**
   * The period the 點名 CTA opens: **today's due period if there is one**, otherwise the
   * earliest due one. Today-first because a stale unchecked period (rained-off class that
   * was never deleted) used to silently drag every later 點名 onto the wrong date — it
   * corrupted two weeks of Bailamore attendance before anyone noticed. The backlog is
   * still surfaced, as `dueForAttendanceCount` + `dueForAttendanceIsBacklog`, not by
   * hijacking the CTA.
   */
  dueForAttendancePeriodId: number | null;
  /** Start of that same period — the date shown on the 點名 CTA. */
  dueForAttendanceDate: Date | null;
  /** End of that same period — paired with dueForAttendanceDate for a "14:00–15:00" style display. */
  dueForAttendanceEndTime: Date | null;
  /** True when the CTA target is *not* today's period — the UI must show its date, not just its time. */
  dueForAttendanceIsBacklog: boolean;
  /** End of the next upcoming period — paired with nextSessionDate. */
  nextSessionEndTime: Date | null;
  /** Start of the earliest period — with lastPeriodEnd, the lesson's 期間. */
  firstPeriodStart: Date | null;
  lastPeriodStart: Date | null;
  lastPeriodEnd: Date | null;
}

/**
 * Pure derivation of everything the lessons list needs from a lesson's periods.
 * Shared by the list API (payload) and refreshLesson (status/endAt) so the
 * "finished / next / due" logic lives in exactly one place.
 */
export const summarizeLessonPeriods = (
  periods: SummarizablePeriod[],
  now: Date
): LessonPeriodSummary => {
  const todayEnd = endOfDay(now);
  const parsed = periods.map((p) => ({
    id: p.id,
    startTime: new Date(p.startTime),
    endTime: new Date(p.endTime),
    attendanceTaken: Boolean(p.attendanceTakenAt),
  }));

  const totalPeriods = parsed.length;
  const attendedCount = parsed.filter((p) => p.attendanceTaken).length;

  const byStartAsc = [...parsed].sort(
    (a, b) => a.startTime.getTime() - b.startTime.getTime()
  );

  const nextSession = byStartAsc.find((p) => p.startTime.getTime() > now.getTime());

  const due = byStartAsc.filter(
    (p) => !p.attendanceTaken && p.startTime.getTime() <= todayEnd.getTime()
  );

  // Today first, earliest-overdue only as a fallback (see LessonPeriodSummary).
  const dueTarget = due.find((p) => isSameDay(p.startTime, now)) ?? due[0] ?? null;

  const lastPeriod = parsed.reduce<(typeof parsed)[number] | null>(
    (latest, p) => (!latest || p.endTime > latest.endTime ? p : latest),
    null
  );

  return {
    totalPeriods,
    attendedCount,
    allAttendanceChecked: totalPeriods > 0 && attendedCount === totalPeriods,
    nextSessionDate: nextSession?.startTime ?? null,
    nextSessionEndTime: nextSession?.endTime ?? null,
    nextSessionPeriodId: nextSession?.id ?? null,
    dueForAttendanceCount: due.length,
    dueForAttendancePeriodId: dueTarget?.id ?? null,
    dueForAttendanceDate: dueTarget?.startTime ?? null,
    dueForAttendanceEndTime: dueTarget?.endTime ?? null,
    dueForAttendanceIsBacklog: dueTarget ? !isSameDay(dueTarget.startTime, now) : false,
    firstPeriodStart: byStartAsc[0]?.startTime ?? null,
    lastPeriodStart: lastPeriod?.startTime ?? null,
    lastPeriodEnd: lastPeriod?.endTime ?? null,
  };
};

export const refreshLesson = async (lessonId: number) => {
  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
  });

  if (!lesson) throw new Error("Lesson not found");

  const periods = await prisma.lessonPeriod.findMany({
    where: {
      lessonId,
    },
  });

  const summary = summarizeLessonPeriods(periods, new Date());

  // Status is rewritten even with no periods: switching kind or ending /
  // reopening a lesson must take effect before anything is scheduled.
  const status = deriveLessonStatus({
    kind: lesson.kind,
    endedAt: lesson.endedAt,
    allAttendanceChecked: summary.allAttendanceChecked,
  });
  await prisma.lesson.update({
    where: { id: lessonId },
    data: {
      ...(summary.lastPeriodEnd ? { endAt: summary.lastPeriodEnd } : {}),
      status,
    },
  });
  // 整期報名期間不算「沒卡」：課結束／重開時，整期學生的需續約要跟著重算。
  if (status !== lesson.status) await refreshNeedsRenewalForLesson(lessonId);
};

/**
 * 幫一門課加時段（課程頁的「＋下一堂」「一次排 4 週」、今天頁的一鍵照上次開課都走這裡）：
 * 報名整期的課時段數不能超過整期堂數；手動結束的課加了時段就重新開始；最後 refreshLesson。
 */
export async function addLessonPeriods(lessonId: number, periods: { startTime: Date; endTime: Date }[]) {
  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: { termSessions: true, _count: { select: { periods: true } } },
  });
  if (lesson && exceedsTermSessions(lesson._count.periods + periods.length, lesson.termSessions)) {
    throw new ApiError(400, "TERM_SESSIONS_EXCEEDED", `整期 ${lesson.termSessions} 堂，已經排了 ${lesson._count.periods} 堂`);
  }

  await prisma.$transaction([
    prisma.lessonPeriod.createMany({
      data: periods.map(({ startTime, endTime }) => ({ lessonId, startTime, endTime })),
    }),
    // Scheduling a lesson that was ended by hand reopens it.
    prisma.lesson.update({ where: { id: lessonId }, data: { endedAt: null } }),
  ]);

  await refreshLesson(lessonId);
}
