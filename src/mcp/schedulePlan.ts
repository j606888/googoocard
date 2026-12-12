import crypto from "crypto";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { ApiError } from "@/lib/apiError";
import { createScheduleEventSchema, updateScheduleEventSchema } from "@/lib/schemas";
import { eventTimeLabel, eventTitle, SCHEDULE_EVENT_LABELS, type ScheduleEventPayload } from "@/lib/scheduleEvents";
import { parseTaipeiDateRange, toTaipeiDateKey, toTaipeiTime } from "@/lib/taipei-date";
import { exceedsTermSessions } from "@/lib/termEnrollment";
import { refreshLesson } from "@/service/lesson";
import {
  closedConflicts,
  createScheduleEvent,
  deleteScheduleEvent,
  findScheduleEvent,
  mergeScheduleEventPatch,
  prepareScheduleEvent,
  updateScheduleEvent,
} from "@/service/scheduleEvents";

/**
 * AI 助手（MCP）改課表的唯一入口：先 `previewPlan` 給老師看，老師同意後 `applyPlan`。
 *
 * 套用一定要帶預覽發的 `confirmationToken`——HMAC 簽過「教室＋人＋到期＋這一份操作」，
 * 內容改一個字、換一間教室、過了 30 分鐘都對不上。AI 不先預覽就寫不進去，
 * 預覽完偷改內容也寫不進去。套用前整份再驗一次，全部合格才開始寫。
 */

const WEEKDAY = ["日", "一", "二", "三", "四", "五", "六"];
const CONFIRM_TTL_MS = 30 * 60 * 1000;
export const MAX_OPERATIONS = 100;

const dateKey = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "日期格式是 YYYY-MM-DD");
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "時間格式是 HH:mm");
const id = z.number().int().positive();

export const operationSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("add_event"), event: createScheduleEventSchema }),
  z.object({ type: z.literal("update_event"), eventId: id, changes: updateScheduleEventSchema }),
  z.object({ type: z.literal("delete_event"), eventId: id }),
  z.object({ type: z.literal("add_period"), lessonId: id, date: dateKey, startTime: clockTime, endTime: clockTime }),
  z.object({ type: z.literal("delete_period"), periodId: id }),
]);
export type PlanOperation = z.infer<typeof operationSchema>;

export const planSchema = z.object({
  operations: z.array(operationSchema).min(1, "至少要有一項變更").max(MAX_OPERATIONS, `一次最多 ${MAX_OPERATIONS} 項`),
});

export type PlanContext = { classroomId: number; userId: number };

export type PlanPreview = {
  ok: boolean;
  /** One line per operation, in order — what the teacher reads before saying yes. */
  summary: string[];
  warnings: string[];
  errors: { index: number; message: string }[];
  confirmationToken?: string;
  expiresAt?: string;
};

const dayLabel = (key: string) => {
  const [, m, d] = key.split("-").map(Number);
  return `${m}/${d}（${WEEKDAY[new Date(`${key}T00:00:00Z`).getUTCDay()]}）`;
};

const taipeiDateTime = (date: string, time: string) => {
  const [h, m] = time.split(":").map(Number);
  return new Date(parseTaipeiDateRange(date).start.getTime() + (h * 60 + m) * 60_000);
};

function describeEvent(e: Pick<ScheduleEventPayload, "kind" | "title" | "startDate" | "endDate" | "startTime" | "endTime">, styleName: string | null) {
  const dates = e.endDate && e.endDate !== e.startDate ? `${dayLabel(e.startDate)}–${dayLabel(e.endDate)}` : dayLabel(e.startDate);
  const time = eventTimeLabel(e) ?? "全天";
  const kind = e.title ? `［${SCHEDULE_EVENT_LABELS[e.kind]}］` : "";
  const style = styleName && !(e.kind === "closed" && !e.title) ? ` · ${styleName}` : "";
  return `${dates} ${time} ${eventTitle(e, styleName)}${kind}${style}`;
}

const errorText = (err: unknown) =>
  err instanceof ApiError ? err.message : err instanceof Error ? err.message : "無法處理";

/** Validate every operation against the classroom as it is now. Never writes. */
export async function previewPlan(ctx: PlanContext, operations: PlanOperation[]): Promise<PlanPreview> {
  const { classroomId } = ctx;
  const summary: string[] = [];
  const warnings: string[] = [];
  const errors: PlanPreview["errors"] = [];

  const styles = new Map(
    (await prisma.danceStyle.findMany({ where: { classroomId }, select: { id: true, name: true } })).map((s) => [s.id, s.name])
  );
  const styleName = (sid: number | null | undefined) => (sid ? styles.get(sid) ?? null : null);

  const deletedPeriods = new Set(operations.flatMap((op) => (op.type === "delete_period" ? [op.periodId] : [])));
  const touchedEvents = new Set<number>();
  const touchedPeriods = new Set<number>();
  const addedPerLesson = new Map<number, number>();

  for (const [index, op] of operations.entries()) {
    const fail = (message: string) => {
      errors.push({ index, message });
      summary.push(`#${index + 1} ✗ ${message}`);
    };
    try {
      switch (op.type) {
        case "add_event": {
          const stored = await prepareScheduleEvent(classroomId, op.event);
          const payload: ScheduleEventPayload = {
            id: 0,
            ...op.event,
            title: stored.title,
            startDate: op.event.startDate,
            endDate: op.event.endDate ?? op.event.startDate,
            startTime: stored.startTime,
            endTime: stored.endTime,
            danceStyleId: stored.danceStyleId,
            locationId: stored.locationId,
            note: stored.note,
            url: stored.url,
          };
          summary.push(`#${index + 1} 新增 ${describeEvent(payload, styleName(payload.danceStyleId))}`);
          const duplicate = await prisma.scheduleEvent.findFirst({
            where: {
              classroomId,
              kind: payload.kind,
              startDate: new Date(`${payload.startDate}T00:00:00Z`),
              startTime: payload.startTime,
              danceStyleId: payload.danceStyleId,
            },
          });
          if (duplicate) warnings.push(`#${index + 1} 課表上已經有一樣的${SCHEDULE_EVENT_LABELS[payload.kind]}（事件 ${duplicate.id}），會變成兩筆`);
          for (const c of await closedConflicts(classroomId, payload)) {
            if (deletedPeriods.has(c.periodId)) continue;
            warnings.push(
              `#${index + 1} 停課那天還有「${c.lessonName}」${dayLabel(toTaipeiDateKey(c.startTime))} ${toTaipeiTime(c.startTime)}（時段 ${c.periodId}）沒有刪，學生會同時看到停課和這堂課`
            );
          }
          break;
        }
        case "update_event": {
          if (touchedEvents.has(op.eventId)) throw new ApiError(400, "DUPLICATE", `事件 ${op.eventId} 在這份變更裡出現兩次`);
          touchedEvents.add(op.eventId);
          const current = await findScheduleEvent(op.eventId, classroomId);
          const merged = mergeScheduleEventPatch(current, op.changes);
          const stored = await prepareScheduleEvent(classroomId, merged);
          const after = {
            ...merged,
            title: stored.title,
            endDate: merged.endDate ?? merged.startDate,
            startTime: stored.startTime,
            endTime: stored.endTime,
          };
          summary.push(
            `#${index + 1} 修改 ${describeEvent(current, styleName(current.danceStyleId))} → ${describeEvent(after, styleName(after.danceStyleId))}`
          );
          break;
        }
        case "delete_event": {
          if (touchedEvents.has(op.eventId)) throw new ApiError(400, "DUPLICATE", `事件 ${op.eventId} 在這份變更裡出現兩次`);
          touchedEvents.add(op.eventId);
          const current = await findScheduleEvent(op.eventId, classroomId);
          summary.push(`#${index + 1} 刪除事件 ${describeEvent(current, styleName(current.danceStyleId))}`);
          break;
        }
        case "add_period": {
          if (op.endTime <= op.startTime) throw new ApiError(400, "INVALID_TIME_RANGE", "結束時間要晚於開始時間");
          const lesson = await prisma.lesson.findFirst({
            where: { id: op.lessonId, classroomId },
            select: { id: true, name: true, endedAt: true, termSessions: true, _count: { select: { periods: true } } },
          });
          if (!lesson) throw new ApiError(404, "NOT_FOUND", `找不到課程 ${op.lessonId}`);
          const added = (addedPerLesson.get(lesson.id) ?? 0) + 1;
          addedPerLesson.set(lesson.id, added);
          if (exceedsTermSessions(lesson._count.periods + added, lesson.termSessions)) {
            throw new ApiError(400, "TERM_SESSIONS_EXCEEDED", `「${lesson.name}」整期 ${lesson.termSessions} 堂，排不下了`);
          }
          const startTime = taipeiDateTime(op.date, op.startTime);
          summary.push(`#${index + 1} 排課 ${dayLabel(op.date)} ${op.startTime}–${op.endTime} 「${lesson.name}」`);
          const same = await prisma.lessonPeriod.findFirst({ where: { lessonId: lesson.id, startTime } });
          if (same) warnings.push(`#${index + 1} 「${lesson.name}」這個時間已經有時段（時段 ${same.id}），會重複`);
          if (lesson.endedAt) warnings.push(`#${index + 1} 「${lesson.name}」已經手動結束，排課會讓它重新開課`);
          break;
        }
        case "delete_period": {
          if (touchedPeriods.has(op.periodId)) throw new ApiError(400, "DUPLICATE", `時段 ${op.periodId} 在這份變更裡出現兩次`);
          touchedPeriods.add(op.periodId);
          const period = await prisma.lessonPeriod.findFirst({
            where: { id: op.periodId, lesson: { classroomId } },
            select: { startTime: true, endTime: true, lesson: { select: { name: true } }, _count: { select: { attendanceRecords: true } } },
          });
          if (!period) throw new ApiError(404, "NOT_FOUND", `找不到時段 ${op.periodId}`);
          if (period._count.attendanceRecords > 0) {
            throw new ApiError(409, "PERIOD_HAS_ATTENDANCE", `「${period.lesson.name}」${dayLabel(toTaipeiDateKey(period.startTime))} 已經有 ${period._count.attendanceRecords} 筆出席紀錄，請老師到課程頁處理`);
          }
          summary.push(
            `#${index + 1} 刪除時段 ${dayLabel(toTaipeiDateKey(period.startTime))} ${toTaipeiTime(period.startTime)}–${toTaipeiTime(period.endTime)} 「${period.lesson.name}」`
          );
          break;
        }
      }
    } catch (err) {
      fail(errorText(err));
    }
  }

  const ok = errors.length === 0;
  if (!ok) return { ok, summary, warnings, errors };
  const expiresAt = Date.now() + CONFIRM_TTL_MS;
  return {
    ok,
    summary,
    warnings,
    errors,
    confirmationToken: signPlan(ctx, operations, expiresAt),
    expiresAt: new Date(expiresAt).toISOString(),
  };
}

function signingSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not set");
  return secret;
}

function planDigest(ctx: PlanContext, operations: PlanOperation[], expiresAt: number) {
  return crypto
    .createHmac("sha256", signingSecret())
    .update(`mcp-plan.${ctx.classroomId}.${ctx.userId}.${expiresAt}.${JSON.stringify(operations)}`)
    .digest("base64url");
}

export function signPlan(ctx: PlanContext, operations: PlanOperation[], expiresAt: number) {
  return `${expiresAt}.${planDigest(ctx, operations, expiresAt)}`;
}

export function verifyPlanToken(ctx: PlanContext, operations: PlanOperation[], token: string): "ok" | "expired" | "mismatch" {
  const [expRaw, digest] = token.split(".");
  const expiresAt = Number(expRaw);
  if (!Number.isFinite(expiresAt) || !digest) return "mismatch";
  const expected = Buffer.from(planDigest(ctx, operations, expiresAt));
  const given = Buffer.from(digest);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return "mismatch";
  return Date.now() > expiresAt ? "expired" : "ok";
}

export type ApplyResult =
  | { ok: true; applied: string[] }
  | { ok: false; reason: "expired" | "mismatch" | "invalid"; message: string; preview?: PlanPreview };

/** Re-validate, check the confirmation, then write in order. */
export async function applyPlan(ctx: PlanContext, operations: PlanOperation[], confirmationToken: string): Promise<ApplyResult> {
  const verdict = verifyPlanToken(ctx, operations, confirmationToken);
  if (verdict === "mismatch") {
    return { ok: false, reason: "mismatch", message: "確認碼和這份變更對不上——內容要跟預覽時一模一樣。請重新預覽並讓老師確認。" };
  }
  if (verdict === "expired") {
    return { ok: false, reason: "expired", message: "確認碼已過期（30 分鐘）。請重新預覽並讓老師確認。" };
  }
  // The classroom may have changed since the preview (someone took attendance, deleted an event…).
  const preview = await previewPlan(ctx, operations);
  if (!preview.ok) {
    return { ok: false, reason: "invalid", message: "課表在預覽之後有變動，有些變更已經不能套用。什麼都沒有寫入。", preview };
  }

  const applied: string[] = [];
  const lessonsToRefresh = new Set<number>();
  for (const [index, op] of operations.entries()) {
    switch (op.type) {
      case "add_event": {
        const event = await createScheduleEvent(ctx.classroomId, op.event);
        applied.push(`${preview.summary[index]}（事件 ${event.id}）`);
        break;
      }
      case "update_event":
        await updateScheduleEvent(op.eventId, ctx.classroomId, op.changes);
        applied.push(preview.summary[index]);
        break;
      case "delete_event":
        await deleteScheduleEvent(op.eventId, ctx.classroomId);
        applied.push(preview.summary[index]);
        break;
      case "add_period": {
        const period = await prisma.lessonPeriod.create({
          data: {
            lessonId: op.lessonId,
            startTime: taipeiDateTime(op.date, op.startTime),
            endTime: taipeiDateTime(op.date, op.endTime),
          },
        });
        // Scheduling a lesson that was ended by hand reopens it (same as the periods API).
        await prisma.lesson.update({ where: { id: op.lessonId }, data: { endedAt: null } });
        lessonsToRefresh.add(op.lessonId);
        applied.push(`${preview.summary[index]}（時段 ${period.id}）`);
        break;
      }
      case "delete_period": {
        const period = await prisma.lessonPeriod.delete({ where: { id: op.periodId }, select: { lessonId: true } });
        lessonsToRefresh.add(period.lessonId);
        applied.push(preview.summary[index]);
        break;
      }
    }
  }
  for (const lessonId of lessonsToRefresh) await refreshLesson(lessonId);
  return { ok: true, applied };
}
