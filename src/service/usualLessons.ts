import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { badRequest, notFound } from "@/lib/apiError";
import { danceStyleSummarySelect } from "@/lib/danceStyles";
import { locationSummarySelect } from "@/lib/locations";
import { teacherSummarySelect } from "@/lib/teachers";
import { closedCoversPeriod } from "@/lib/scheduleEvents";
import { addDaysToDateKey, parseTaipeiDateRange, toTaipeiDateKey, toTaipeiTime } from "@/lib/taipei-date";
import { addLessonPeriods } from "@/service/lesson";
import { listScheduleEvents } from "@/service/scheduleEvents";
import { notifyMembers } from "@/service/push";

/**
 * 「平常有課、今天還沒開」：持續開課的課，平常這個星期幾、這個時間有上，今天卻沒排時段。
 * 沒排的話學生在 LINE 簽到看不到這堂——今天頁出一張卡（照上次一鍵開課），開課前 1 小時也推播。
 *
 * 規則（2026-12-20）：
 * - 只看「持續開課」（kind = ongoing）、沒被手動結束的課。固定期數的課整期日期是事先排好的，
 *   少一天多半是故意的（放假、期中停一週），不提醒。
 * - 最近 USUAL_LOOKBACK_WEEKS 週裡，同星期幾＋同開始時間（台北）至少 USUAL_MIN_PERIODS 堂，
 *   而且最近一堂在 USUAL_RECENT_WEEKS 週內（停掉一個月的課不再提醒）。
 * - 今天那門課沒有任何時段、同課種（groupId）的別門課今天也沒有時段（換期了），
 *   也沒有蓋到它的停課（`closedCoversPeriod()`）。
 * 今天的時段照上次那堂的時間、長度。老師／小幫手／收的卡是 Lesson 層級，本來就跟上次一樣。
 */
export const USUAL_LOOKBACK_WEEKS = 8;
export const USUAL_RECENT_WEEKS = 4;
export const USUAL_MIN_PERIODS = 2;
/** 「之後每週都開」一次開幾週（含今天）。 */
export const QUICK_OPEN_MAX_WEEKS = 4;

const usualLessonSelect = {
  id: true,
  name: true,
  groupId: true,
  danceStyleId: true,
  locationId: true,
  danceStyle: { select: danceStyleSummarySelect },
  location: { select: locationSummarySelect },
  teachers: { select: { teacher: { select: { ...teacherSummarySelect, userId: true } } }, orderBy: { id: "asc" } },
  assistants: { select: { teacher: { select: { ...teacherSummarySelect, userId: true } } }, orderBy: { id: "asc" } },
  cards: { select: { card: { select: { id: true, name: true } } }, orderBy: { id: "asc" } },
} satisfies Prisma.LessonSelect;

type UsualLessonRow = Prisma.LessonGetPayload<{ select: typeof usualLessonSelect }>;

export type UsualLesson = {
  lessonId: number;
  lessonName: string;
  danceStyle: UsualLessonRow["danceStyle"];
  location: UsualLessonRow["location"];
  teachers: { id: number; name: string; color: string }[];
  assistants: { id: number; name: string; color: string }[];
  cards: { id: number; name: string }[];
  /** 上次那堂：照它的時間開；quick-open 帶它的 id。 */
  lastPeriodId: number;
  lastStartTime: Date;
  /** 今天要開的時段。 */
  startTime: Date;
  endTime: Date;
  /** 這堂課的老師＋小幫手裡有帳號的人（推播收件人；不回給前端）。 */
  staffUserIds: number[];
};

const weekdayOfKey = (key: string) => new Date(`${key}T00:00:00Z`).getUTCDay();

/** 把 `period` 的時間（台北的時分＋長度）搬到 `dateKey` 那天。 */
function shiftToDate(period: { startTime: Date; endTime: Date }, dateKey: string) {
  const offset = period.startTime.getTime() - parseTaipeiDateRange(toTaipeiDateKey(period.startTime)).start.getTime();
  const startTime = new Date(parseTaipeiDateRange(dateKey).start.getTime() + offset);
  const endTime = new Date(startTime.getTime() + (period.endTime.getTime() - period.startTime.getTime()));
  return { startTime, endTime };
}

const person = (t: { teacher: { id: number; name: string; color: string } }) => ({
  id: t.teacher.id,
  name: t.teacher.name,
  color: t.teacher.color,
});

/** `now` 那天（台北）平常有課、還沒開的時段，照開始時間排。 */
export async function findUsualUnopened(classroomId: number, now: Date): Promise<UsualLesson[]> {
  const todayKey = toTaipeiDateKey(now);
  const today = parseTaipeiDateRange(todayKey);
  const weekday = weekdayOfKey(todayKey);
  const lookbackStart = parseTaipeiDateRange(addDaysToDateKey(todayKey, -7 * USUAL_LOOKBACK_WEEKS)).start;
  const recentStart = parseTaipeiDateRange(addDaysToDateKey(todayKey, -7 * USUAL_RECENT_WEEKS)).start;

  const past = await prisma.lessonPeriod.findMany({
    where: {
      startTime: { gte: lookbackStart, lt: today.start },
      lesson: { classroomId, kind: "ongoing", endedAt: null },
    },
    select: { id: true, lessonId: true, startTime: true, endTime: true },
    orderBy: { startTime: "asc" },
  });

  // 同一門課、同一個開始時間（台北）的那幾堂。asc 排，最後一筆就是上次。
  const slots = new Map<string, { count: number; last: (typeof past)[number] }>();
  for (const p of past) {
    if (weekdayOfKey(toTaipeiDateKey(p.startTime)) !== weekday) continue;
    const key = `${p.lessonId}|${toTaipeiTime(p.startTime)}`;
    const slot = slots.get(key);
    slots.set(key, { count: (slot?.count ?? 0) + 1, last: p });
  }
  const candidates = [...slots.values()].filter(
    (s) => s.count >= USUAL_MIN_PERIODS && s.last.startTime >= recentStart
  );
  if (candidates.length === 0) return [];

  const [lessons, todayPeriods, events] = await Promise.all([
    prisma.lesson.findMany({
      where: { id: { in: [...new Set(candidates.map((c) => c.last.lessonId))] } },
      select: usualLessonSelect,
    }),
    prisma.lessonPeriod.findMany({
      where: { startTime: { gte: today.start, lt: today.end }, lesson: { classroomId } },
      select: { lessonId: true, lesson: { select: { groupId: true } } },
    }),
    listScheduleEvents(classroomId, todayKey, todayKey, { kind: "closed" }),
  ]);
  const lessonById = new Map(lessons.map((l) => [l.id, l]));
  const openedLessons = new Set(todayPeriods.map((p) => p.lessonId));
  const openedGroups = new Set(todayPeriods.map((p) => p.lesson.groupId).filter((id) => id !== null));

  const result: UsualLesson[] = [];
  for (const { last } of candidates) {
    const lesson = lessonById.get(last.lessonId);
    if (!lesson) continue;
    if (openedLessons.has(lesson.id)) continue;
    if (lesson.groupId !== null && openedGroups.has(lesson.groupId)) continue;
    const covered = events.some((e) =>
      closedCoversPeriod(e, { dateKey: todayKey, danceStyleId: lesson.danceStyleId, locationId: lesson.locationId })
    );
    if (covered) continue;

    const staff = [...lesson.teachers, ...lesson.assistants]
      .map((t) => t.teacher.userId)
      .filter((id): id is number => id !== null);
    result.push({
      lessonId: lesson.id,
      lessonName: lesson.name,
      danceStyle: lesson.danceStyle,
      location: lesson.location,
      teachers: lesson.teachers.map(person),
      assistants: lesson.assistants.map(person),
      cards: lesson.cards.map((c) => c.card),
      lastPeriodId: last.id,
      lastStartTime: last.startTime,
      ...shiftToDate(last, todayKey),
      staffUserIds: [...new Set(staff)],
    });
  }
  return result.sort((a, b) => a.startTime.getTime() - b.startTime.getTime() || a.lessonId - b.lessonId);
}

/** 今天頁看到的：管理員看全教室；其他人只看自己教的、當小幫手的課。 */
export async function usualUnopenedFor(
  classroomId: number,
  now: Date,
  viewer: { userId: number; isAdmin: boolean }
) {
  const all = await findUsualUnopened(classroomId, now);
  const visible = viewer.isAdmin ? all : all.filter((u) => u.staffUserIds.includes(viewer.userId));
  return visible.map((u) => {
    const rest: Omit<UsualLesson, "staffUserIds"> & { staffUserIds?: number[] } = { ...u };
    delete rest.staffUserIds;
    return rest;
  });
}

/**
 * 照上次那堂（`fromPeriodId`）的時間開今天的時段；`weeks` > 1 時也開之後幾週的同一天。
 * 那天這門課已經有時段就跳過（重按不會開兩堂）；之後幾週碰到停課也跳過，今天的照開（老師自己按的）。
 * 回傳今天那堂的 id（新開的或本來就有的），前端直接帶去點名。
 */
export async function quickOpenLesson(
  classroomId: number,
  lessonId: number,
  { fromPeriodId, weeks }: { fromPeriodId: number; weeks: number },
  now: Date
): Promise<{ periodId: number; created: number }> {
  const from = await prisma.lessonPeriod.findFirst({
    where: { id: fromPeriodId, lessonId, lesson: { classroomId } },
    select: {
      startTime: true,
      endTime: true,
      lesson: { select: { danceStyleId: true, locationId: true } },
    },
  });
  if (!from) throw notFound("Period not found");

  const todayKey = toTaipeiDateKey(now);
  const dateKeys = Array.from({ length: weeks }, (_, i) => addDaysToDateKey(todayKey, 7 * i));
  const lastKey = dateKeys[dateKeys.length - 1];
  const [existing, closed] = await Promise.all([
    prisma.lessonPeriod.findMany({
      where: {
        lessonId,
        startTime: { gte: parseTaipeiDateRange(todayKey).start, lt: parseTaipeiDateRange(lastKey).end },
      },
      select: { id: true, startTime: true },
    }),
    weeks > 1 ? listScheduleEvents(classroomId, addDaysToDateKey(todayKey, 7), lastKey, { kind: "closed" }) : [],
  ]);
  const takenKeys = new Set(existing.map((p) => toTaipeiDateKey(p.startTime)));

  const toCreate = dateKeys
    .filter((key) => !takenKeys.has(key))
    .filter(
      (key) =>
        key === todayKey ||
        !closed.some((e) =>
          closedCoversPeriod(e, {
            dateKey: key,
            danceStyleId: from.lesson.danceStyleId,
            locationId: from.lesson.locationId,
          })
        )
    )
    .map((key) => shiftToDate(from, key));

  if (toCreate.length > 0) await addLessonPeriods(lessonId, toCreate);

  const todayPeriod = await prisma.lessonPeriod.findFirst({
    where: { lessonId, startTime: { gte: parseTaipeiDateRange(todayKey).start, lt: parseTaipeiDateRange(todayKey).end } },
    orderBy: { startTime: "asc" },
    select: { id: true },
  });
  if (!todayPeriod) throw badRequest("NOT_OPENED", "今天這堂沒開成");
  return { periodId: todayPeriod.id, created: toCreate.length };
}

export const USUAL_REMINDER_LEAD_MINUTES = 60;
/** 跟排程（每 5 分鐘）一樣寬：開課前 60 分鐘落在這一輪的窗內才發，不用記發過沒。 */
const REMINDER_WINDOW_MINUTES = 5;

const WEEKDAY_LABELS = ["日", "一", "二", "三", "四", "五", "六"];

/**
 * 開課前 1 小時：平常有課、今天還沒開的，推給上次那堂課的老師＋小幫手（有帳號的）。
 * 不記「發過沒」：開始前 60 分鐘只會落在一輪的窗內；有人開了課或按了「今天不上課」就不會再被找到。
 */
export async function sendUsualLessonReminders(now: Date): Promise<number> {
  const windowEnd = new Date(now.getTime() + USUAL_REMINDER_LEAD_MINUTES * 60 * 1000);
  const windowStart = new Date(windowEnd.getTime() - REMINDER_WINDOW_MINUTES * 60 * 1000);
  // 有持續開課的教室才需要算（教室不多，每輪各算一次）。
  const classrooms = await prisma.lesson.findMany({
    where: { kind: "ongoing", endedAt: null, classroom: { deletedAt: null } },
    distinct: ["classroomId"],
    select: { classroomId: true },
  });

  let sent = 0;
  for (const { classroomId } of classrooms) {
    const usual = await findUsualUnopened(classroomId, now);
    for (const u of usual) {
      if (u.startTime <= windowStart || u.startTime > windowEnd) continue;
      await notifyMembers(classroomId, u.staffUserIds, {
        type: "USUAL_LESSON_UNOPENED",
        title: `${toTaipeiTime(u.startTime)} 的 ${u.lessonName} 還沒開課`,
        body: `平常週${WEEKDAY_LABELS[weekdayOfKey(toTaipeiDateKey(u.startTime))]}這時候有課。點一下照上次開一堂，學生才能簽到。`,
        path: "/today",
      });
      sent++;
    }
  }
  return sent;
}
