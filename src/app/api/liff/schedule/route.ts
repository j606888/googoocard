import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { bearerToken } from "@/lib/liffAuth";
import { danceStyleSummarySelect } from "@/lib/danceStyles";
import { lessonLevelLabel } from "@/lib/danceLevels";
import { addDaysToDateKey, parseTaipeiMonthRange, toTaipeiMonthKey } from "@/lib/taipei-date";
import { resolveLiffClassroom } from "@/service/liffClassroom";
import { listScheduleEvents } from "@/service/scheduleEvents";
import { selfEnrollOffers, studentPlans, type StudentPlan } from "@/service/studentPlan";
import { getSchedulePoster } from "@/service/schedulePosters";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

// LIFF「課表」月曆：一個月（台北）的所有時段。學生和還沒綁定的人都能看——教室怎麼選見
// resolveLiffClassroom。帶 studentId 時多回 myLessonIds（他上過或報名的課），給「我的課」篩選。
// 手動結束的課（endedAt）只列結束前的時段。`events` = 課表事件（體驗課／練習／Party／停課…），
// 每堂的 `plan` = 這位學生的狀態（還能改的堂才有），`termOffers` = 他可以自己報整期的課。
// 跨月的事件只要有一天落在範圍裡就列。`poster` = 那個月的課表海報（沒有是 null）。
export async function GET(request: Request) {
  const url = new URL(request.url);
  const monthParam = url.searchParams.get("month");
  const month = monthParam && MONTH.test(monthParam) ? monthParam : toTaipeiMonthKey(new Date());

  const resolved = await resolveLiffClassroom(bearerToken(request), {
    studentId: Number(url.searchParams.get("studentId")) || undefined,
    classroomId: Number(url.searchParams.get("classroomId")) || undefined,
  });
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error, classrooms: resolved.classrooms }, { status: resolved.status });
  }
  const { classroom, student, listed } = resolved;

  const { start, end } = parseTaipeiMonthRange(month);
  const lastDay = addDaysToDateKey(`${shiftMonthKey(month)}-01`, -1);
  const [periods, locations, myLessons, events, poster] = await Promise.all([
    prisma.lessonPeriod.findMany({
      where: { startTime: { gte: start, lt: end }, lesson: { classroomId: classroom.id } },
      orderBy: { startTime: "asc" },
      select: {
        id: true,
        startTime: true,
        endTime: true,
        lessonId: true,
        attendanceTakenAt: true,
        lesson: {
          select: {
            id: true,
            name: true,
            level: true,
            endedAt: true,
            danceStyle: { select: danceStyleSummarySelect },
            location: { select: { id: true, name: true } },
            teachers: { select: { teacher: { select: { name: true } } }, orderBy: { id: "asc" } },
          },
        },
      },
    }),
    prisma.location.findMany({
      where: { classroomId: classroom.id, archivedAt: null },
      select: { id: true, name: true },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    }),
    student
      ? prisma.lessonStudent.findMany({ where: { studentId: student.id }, select: { lessonId: true } })
      : Promise.resolve([]),
    listScheduleEvents(classroom.id, `${month}-01`, lastDay),
    getSchedulePoster(classroom.id, month),
  ]);

  const visible = periods.filter((p) => !p.lesson.endedAt || p.startTime < p.lesson.endedAt);
  const styles = new Map(visible.map((p) => [p.lesson.danceStyle.id, p.lesson.danceStyle]));
  // A style only an event names (a Zouk 停課 in a month with no Zouk lesson) still needs its chip and colour.
  const missingStyleIds = [
    ...new Set(events.map((e) => e.danceStyleId).filter((id): id is number => id !== null && !styles.has(id))),
  ];
  if (missingStyleIds.length) {
    const extra = await prisma.danceStyle.findMany({
      where: { id: { in: missingStyleIds }, classroomId: classroom.id },
      select: danceStyleSummarySelect,
    });
    for (const s of extra) styles.set(s.id, s);
  }

  // 學生自己的狀態（我會去／請假）和可以自己報的整期；訪客沒有。
  const [plans, termOffers] = student
    ? await Promise.all([
        studentPlans(student.id, visible),
        selfEnrollOffers(student.id, [...new Set(visible.map((p) => p.lessonId))]),
      ])
    : [new Map<number, StudentPlan>(), []];

  return NextResponse.json({
    classroom,
    month,
    termOffers,
    classrooms: listed.length > 1 ? listed : [],
    locations,
    danceStyles: [...styles.values()],
    myLessonIds: [...new Set(myLessons.map((l) => l.lessonId))],
    periods: visible.map((p) => ({
      id: p.id,
      lessonId: p.lesson.id,
      startTime: p.startTime,
      endTime: p.endTime,
      lessonName: p.lesson.name,
      danceStyleId: p.lesson.danceStyle.id,
      levelLabel: lessonLevelLabel(p.lesson.danceStyle, p.lesson.level),
      teacherNames: p.lesson.teachers.map((t) => t.teacher.name),
      location: p.lesson.location,
      plan: plans.get(p.id) ?? null,
    })),
    events,
    poster,
  });
}

/** `"2026-12"` → `"2027-01"`. */
function shiftMonthKey(month: string): string {
  const [year, m] = month.split("-").map(Number);
  return m === 12 ? `${year + 1}-01` : `${year}-${String(m + 1).padStart(2, "0")}`;
}
