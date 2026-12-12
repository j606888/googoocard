import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { bearerToken } from "@/lib/liffAuth";
import { danceStyleSummarySelect } from "@/lib/danceStyles";
import { lessonLevelLabel } from "@/lib/danceLevels";
import { addDaysToDateKey, parseTaipeiMonthRange, toTaipeiMonthKey } from "@/lib/taipei-date";
import { resolveLiffClassroom } from "@/service/liffClassroom";
import { listScheduleEvents } from "@/service/scheduleEvents";
import { getSchedulePoster } from "@/service/schedulePosters";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_MONTHS = 6;

// LIFF「課表」月曆：一個月（台北）的所有時段。學生和還沒綁定的人都能看——教室怎麼選見
// resolveLiffClassroom。帶 studentId 時多回 myLessonIds（他上過或報名的課），給「我的課」篩選。
// 手動結束的課（endedAt）只列結束前的時段。`events` = 課表事件（體驗課／練習／Party／停課…），
// 跨月的事件只要有一天落在範圍裡就列。`?months=N`（1–6，預設 1）從 `month` 起連續給 N 個月，
// 給「清單」用；`months` = 涵蓋的月份。`posters` = 這些月份有的課表海報，`poster` = 第一個月的。
export async function GET(request: Request) {
  const url = new URL(request.url);
  const monthParam = url.searchParams.get("month");
  const month = monthParam && MONTH.test(monthParam) ? monthParam : toTaipeiMonthKey(new Date());

  const monthCount = Math.min(Math.max(Math.trunc(Number(url.searchParams.get("months"))) || 1, 1), MAX_MONTHS);
  const months = [month];
  while (months.length < monthCount) months.push(shiftMonthKey(months[months.length - 1]));
  const lastMonth = months[months.length - 1];

  const resolved = await resolveLiffClassroom(bearerToken(request), {
    studentId: Number(url.searchParams.get("studentId")) || undefined,
    classroomId: Number(url.searchParams.get("classroomId")) || undefined,
  });
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error, classrooms: resolved.classrooms }, { status: resolved.status });
  }
  const { classroom, student, listed } = resolved;

  const { start } = parseTaipeiMonthRange(month);
  const { end } = parseTaipeiMonthRange(lastMonth);
  const lastDay = addDaysToDateKey(`${shiftMonthKey(lastMonth)}-01`, -1);
  const [periods, locations, myLessons, events, posters] = await Promise.all([
    prisma.lessonPeriod.findMany({
      where: { startTime: { gte: start, lt: end }, lesson: { classroomId: classroom.id } },
      orderBy: { startTime: "asc" },
      select: {
        id: true,
        startTime: true,
        endTime: true,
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
    Promise.all(months.map((m) => getSchedulePoster(classroom.id, m))),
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

  return NextResponse.json({
    classroom,
    month,
    months,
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
    })),
    events,
    poster: posters[0],
    posters: posters.filter((p) => p !== null),
  });
}

/** `"2026-12"` → `"2027-01"`. */
function shiftMonthKey(month: string): string {
  const [year, m] = month.split("-").map(Number);
  return m === 12 ? `${year + 1}-01` : `${year}-${String(m + 1).padStart(2, "0")}`;
}
