import type { Prisma, ScheduleEvent } from "@prisma/client";
import prisma from "@/lib/prisma";
import { badRequest, notFound } from "@/lib/apiError";
import { requireDanceStyleInClassroom, requireLocationInClassroom } from "@/lib/authz";
import { MAX_EVENT_DAYS, type ScheduleEventKind, type ScheduleEventPayload } from "@/lib/scheduleEvents";
import { addDaysToDateKey, parseTaipeiDateRange } from "@/lib/taipei-date";

/**
 * 課表事件（體驗課／練習／Party／停課／活動／公告）的讀寫。路由、LIFF、LINE bot 都走這裡，
 * 之後的 MCP 也是——驗證（舞種、分部要是這間教室的；日期區間）只寫一次。
 */

/** `@db.Date` columns come back as UTC midnight of that calendar day. */
const dateKeyOfDbDate = (d: Date) => d.toISOString().slice(0, 10);
const dbDateOf = (key: string) => new Date(`${key}T00:00:00Z`);

export function toScheduleEventPayload(row: ScheduleEvent): ScheduleEventPayload {
  return {
    id: row.id,
    kind: row.kind as ScheduleEventKind,
    title: row.title,
    startDate: dateKeyOfDbDate(row.startDate),
    endDate: dateKeyOfDbDate(row.endDate),
    startTime: row.startTime,
    endTime: row.endTime,
    danceStyleId: row.danceStyleId,
    locationId: row.locationId,
    note: row.note,
    url: row.url,
  };
}

/** Events overlapping Taipei days `fromKey`..`toKey` (inclusive), in day/time order. */
export async function listScheduleEvents(
  classroomId: number,
  fromKey: string,
  toKey: string,
  where: Prisma.ScheduleEventWhereInput = {}
): Promise<ScheduleEventPayload[]> {
  const rows = await prisma.scheduleEvent.findMany({
    where: {
      ...where,
      classroomId,
      startDate: { lte: dbDateOf(toKey) },
      endDate: { gte: dbDateOf(fromKey) },
    },
    orderBy: [{ startDate: "asc" }, { startTime: "asc" }, { id: "asc" }],
  });
  return rows.map(toScheduleEventPayload);
}

export type ScheduleEventInput = {
  kind: ScheduleEventKind;
  title?: string | null;
  startDate: string;
  endDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  danceStyleId?: number | null;
  locationId?: number | null;
  note?: string | null;
  url?: string | null;
};

/**
 * Resolve defaults and validate references; the result is what gets stored.
 * Exported so the MCP preview validates with exactly the same rules before writing.
 */
export async function prepareScheduleEvent(classroomId: number, input: ScheduleEventInput) {
  const endDate = input.endDate ?? input.startDate;
  if (endDate < input.startDate) throw badRequest("INVALID_DATE_RANGE", "結束日期不能早於開始日期");
  if (addDaysToDateKey(input.startDate, MAX_EVENT_DAYS - 1) < endDate) {
    throw badRequest("INVALID_DATE_RANGE", `最多 ${MAX_EVENT_DAYS} 天`);
  }
  // 停課 is a whole day by definition — a time on it would only confuse.
  const allDay = input.kind === "closed";
  const startTime = allDay ? null : (input.startTime ?? null);
  const endTime = allDay || !startTime ? null : (input.endTime ?? null);
  if (startTime && endTime && endTime <= startTime) {
    throw badRequest("INVALID_TIME_RANGE", "結束時間要晚於開始時間");
  }
  if (input.danceStyleId) await requireDanceStyleInClassroom(input.danceStyleId, classroomId);
  if (input.locationId) await requireLocationInClassroom(input.locationId, classroomId);

  return {
    kind: input.kind,
    title: input.title ?? null,
    startDate: dbDateOf(input.startDate),
    endDate: dbDateOf(endDate),
    startTime,
    endTime,
    danceStyleId: input.danceStyleId ?? null,
    locationId: input.locationId ?? null,
    note: input.note ?? null,
    url: input.url ?? null,
  };
}

export async function createScheduleEvent(classroomId: number, input: ScheduleEventInput) {
  const row = await prisma.scheduleEvent.create({ data: { classroomId, ...(await prepareScheduleEvent(classroomId, input)) } });
  return toScheduleEventPayload(row);
}

export async function findScheduleEvent(id: number, classroomId: number) {
  const row = await prisma.scheduleEvent.findFirst({ where: { id, classroomId } });
  if (!row) throw notFound("Schedule event");
  return toScheduleEventPayload(row);
}

/** PATCH semantics: omitted fields keep their value, `null` clears. */
export function mergeScheduleEventPatch(current: ScheduleEventPayload, patch: Partial<ScheduleEventInput>): ScheduleEventInput {
  const merged: ScheduleEventInput = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) (merged as Record<string, unknown>)[key] = value;
  }
  // Moving the start of a one-day event moves its end with it.
  if (patch.startDate && patch.endDate === undefined && current.startDate === current.endDate) {
    merged.endDate = patch.startDate;
  }
  return merged;
}

export async function updateScheduleEvent(id: number, classroomId: number, patch: Partial<ScheduleEventInput>) {
  const current = await findScheduleEvent(id, classroomId);
  const merged = mergeScheduleEventPatch(current, patch);
  const row = await prisma.scheduleEvent.update({ where: { id }, data: await prepareScheduleEvent(classroomId, merged) });
  return toScheduleEventPayload(row);
}

export async function deleteScheduleEvent(id: number, classroomId: number) {
  await findScheduleEvent(id, classroomId);
  await prisma.scheduleEvent.delete({ where: { id } });
}

export type ClosedConflict = {
  periodId: number;
  lessonId: number;
  lessonName: string;
  startTime: Date;
  attendanceCount: number;
};

/**
 * Lesson periods still on the calendar inside a 停課 (same days, and its
 * style／location when it names one). The teacher decides whether to delete
 * them — a 停課 never deletes anything by itself.
 */
export async function closedConflicts(classroomId: number, event: ScheduleEventPayload): Promise<ClosedConflict[]> {
  if (event.kind !== "closed") return [];
  const periods = await prisma.lessonPeriod.findMany({
    where: {
      startTime: {
        gte: parseTaipeiDateRange(event.startDate).start,
        lt: parseTaipeiDateRange(event.endDate).end,
      },
      lesson: {
        classroomId,
        endedAt: null,
        ...(event.danceStyleId ? { danceStyleId: event.danceStyleId } : {}),
        ...(event.locationId ? { locationId: event.locationId } : {}),
      },
    },
    orderBy: { startTime: "asc" },
    select: {
      id: true,
      startTime: true,
      lesson: { select: { id: true, name: true } },
      _count: { select: { attendanceRecords: true } },
    },
  });
  return periods.map((p) => ({
    periodId: p.id,
    lessonId: p.lesson.id,
    lessonName: p.lesson.name,
    startTime: p.startTime,
    attendanceCount: p._count.attendanceRecords,
  }));
}
