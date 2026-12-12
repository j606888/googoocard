import { z } from "zod";
import prisma from "@/lib/prisma";
import { danceStyleSummarySelect } from "@/lib/danceStyles";
import { lessonLevelLabel } from "@/lib/danceLevels";
import { SCHEDULE_EVENT_KINDS, SCHEDULE_EVENT_LABELS } from "@/lib/scheduleEvents";
import { addDaysToDateKey, parseTaipeiMonthRange, toTaipeiDateKey, toTaipeiTime } from "@/lib/taipei-date";
import { listScheduleEvents } from "@/service/scheduleEvents";
import { getSchedulePoster } from "@/service/schedulePosters";
import { applyPlan, MAX_OPERATIONS, planSchema, previewPlan, type PlanContext } from "./schedulePlan";

/**
 * The AI 助手's tools. Input schemas are hand-written JSON Schema (the model reads
 * the descriptions); every call is still validated with zod before anything runs.
 */

export type ToolContext = PlanContext & { role: string };

type Tool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean };
  run: (ctx: ToolContext, args: unknown) => Promise<unknown>;
};

const monthSchema = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "month 格式是 YYYY-MM") });

const nextMonthKey = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};

const eventSchemaJson = {
  type: "object",
  required: ["kind", "startDate"],
  properties: {
    kind: {
      type: "string",
      enum: [...SCHEDULE_EVENT_KINDS],
      description: `trial=${SCHEDULE_EVENT_LABELS.trial}, practice=${SCHEDULE_EVENT_LABELS.practice}, party=Party, closed=${SCHEDULE_EVENT_LABELS.closed}（永遠全天）, event=${SCHEDULE_EVENT_LABELS.event}（外部活動、工作坊）, notice=${SCHEDULE_EVENT_LABELS.notice}`,
    },
    title: { type: ["string", "null"], maxLength: 60, description: "可省略：省略就顯示類型名稱（例如「練習」）。外部活動請寫活動名稱。" },
    startDate: { type: "string", description: "台北日期 YYYY-MM-DD" },
    endDate: { type: ["string", "null"], description: "跨天活動的最後一天（含）；單日省略" },
    startTime: { type: ["string", "null"], description: "台北時間 HH:mm；全天省略" },
    endTime: { type: ["string", "null"], description: "台北時間 HH:mm" },
    danceStyleId: { type: ["integer", "null"], description: "只跟某個舞種有關時填（例如只停 Zouk）；用 get_classroom 的舞種 id" },
    locationId: { type: ["integer", "null"], description: "只在某個分部時填；用 get_classroom 的分部 id" },
    note: { type: ["string", "null"], maxLength: 500, description: "學生看得到的備註，例如「國定假日照常上課」" },
    url: { type: ["string", "null"], description: "報名表等連結（http/https）" },
  },
};

const operationsJson = {
  type: "array",
  minItems: 1,
  maxItems: MAX_OPERATIONS,
  description: "要做的變更，依序執行",
  items: {
    oneOf: [
      {
        type: "object",
        title: "新增課表事件",
        required: ["type", "event"],
        properties: { type: { const: "add_event" }, event: eventSchemaJson },
      },
      {
        type: "object",
        title: "修改課表事件（只放要改的欄位；null = 清掉）",
        required: ["type", "eventId", "changes"],
        properties: {
          type: { const: "update_event" },
          eventId: { type: "integer" },
          changes: { ...eventSchemaJson, required: [] },
        },
      },
      {
        type: "object",
        title: "刪除課表事件",
        required: ["type", "eventId"],
        properties: { type: { const: "delete_event" }, eventId: { type: "integer" } },
      },
      {
        type: "object",
        title: "幫既有課程加一個上課時段（會點名、扣卡的正式課）",
        required: ["type", "lessonId", "date", "startTime", "endTime"],
        properties: {
          type: { const: "add_period" },
          lessonId: { type: "integer", description: "get_classroom 的課程 id" },
          date: { type: "string", description: "台北日期 YYYY-MM-DD" },
          startTime: { type: "string", description: "HH:mm" },
          endTime: { type: "string", description: "HH:mm" },
        },
      },
      {
        type: "object",
        title: "刪除一個上課時段（停課那天不上的課）",
        required: ["type", "periodId"],
        properties: { type: { const: "delete_period" }, periodId: { type: "integer", description: "list_schedule 的時段 id" } },
      },
    ],
  },
};

export const TOOLS: Tool[] = [
  {
    name: "get_classroom",
    title: "教室資料",
    description:
      "這間教室的基本資料：今天日期（台北）、舞種、分部、進行中的課程（含 id、程度、最近和下一個時段）、課表事件類型。改課表前先呼叫，拿 id 對照。",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async ({ classroomId }) => {
      const now = new Date();
      const [classroom, styles, locations, lessons] = await Promise.all([
        prisma.classroom.findUniqueOrThrow({ where: { id: classroomId }, select: { name: true } }),
        prisma.danceStyle.findMany({
          where: { classroomId, archivedAt: null },
          select: { id: true, name: true, hasLevels: true },
          orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        }),
        prisma.location.findMany({
          where: { classroomId, archivedAt: null },
          select: { id: true, name: true, address: true },
          orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        }),
        prisma.lesson.findMany({
          where: { classroomId, endedAt: null, status: "inProgress" },
          select: {
            id: true,
            name: true,
            kind: true,
            level: true,
            danceStyle: { select: danceStyleSummarySelect },
            location: { select: { id: true, name: true } },
            teachers: { select: { teacher: { select: { name: true } } } },
            periods: { select: { startTime: true, endTime: true }, orderBy: { startTime: "asc" } },
          },
          orderBy: { id: "asc" },
        }),
      ]);
      const slot = (p?: { startTime: Date; endTime: Date }) =>
        p ? `${toTaipeiDateKey(p.startTime)} ${toTaipeiTime(p.startTime)}–${toTaipeiTime(p.endTime)}` : null;
      return {
        classroom: classroom.name,
        today: toTaipeiDateKey(now),
        timezone: "Asia/Taipei",
        danceStyles: styles,
        locations,
        eventKinds: SCHEDULE_EVENT_LABELS,
        lessons: lessons.map((l) => ({
          id: l.id,
          name: l.name,
          danceStyle: { id: l.danceStyle.id, name: l.danceStyle.name },
          level: lessonLevelLabel(l.danceStyle, l.level),
          kind: l.kind === "ongoing" ? "持續開課" : "固定期數",
          location: l.location,
          teachers: l.teachers.map((t) => t.teacher.name),
          periodCount: l.periods.length,
          lastPeriod: slot(l.periods.filter((p) => p.startTime < now).at(-1)),
          nextPeriod: slot(l.periods.find((p) => p.startTime >= now)),
        })),
      };
    },
  },
  {
    name: "list_schedule",
    title: "某個月的課表",
    description:
      "一個月（台北）的課表：上課時段（含時段 id、課程 id、是否已點名）、課表事件（含事件 id）、這個月有沒有海報。改之前先看，避免重複新增。",
    inputSchema: {
      type: "object",
      required: ["month"],
      properties: { month: { type: "string", description: "YYYY-MM" } },
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async ({ classroomId }, args) => {
      const { month } = monthSchema.parse(args);
      const { start, end } = parseTaipeiMonthRange(month);
      const [periods, events, poster, styles] = await Promise.all([
        prisma.lessonPeriod.findMany({
          where: { startTime: { gte: start, lt: end }, lesson: { classroomId } },
          orderBy: { startTime: "asc" },
          select: {
            id: true,
            startTime: true,
            endTime: true,
            attendanceTakenAt: true,
            lesson: { select: { id: true, name: true, danceStyle: { select: { name: true } }, location: { select: { name: true } } } },
            _count: { select: { attendanceRecords: true } },
          },
        }),
        listScheduleEvents(classroomId, `${month}-01`, addDaysToDateKey(`${nextMonthKey(month)}-01`, -1)),
        getSchedulePoster(classroomId, month),
        prisma.danceStyle.findMany({ where: { classroomId }, select: { id: true, name: true } }),
      ]);
      const styleNames = new Map(styles.map((s) => [s.id, s.name]));
      return {
        month,
        periods: periods.map((p) => ({
          periodId: p.id,
          lessonId: p.lesson.id,
          lesson: p.lesson.name,
          danceStyle: p.lesson.danceStyle.name,
          location: p.lesson.location?.name ?? null,
          date: toTaipeiDateKey(p.startTime),
          startTime: toTaipeiTime(p.startTime),
          endTime: toTaipeiTime(p.endTime),
          attendanceTaken: p.attendanceTakenAt !== null,
          attendanceCount: p._count.attendanceRecords,
        })),
        events: events.map((e) => ({ ...e, kindLabel: SCHEDULE_EVENT_LABELS[e.kind], danceStyle: e.danceStyleId ? styleNames.get(e.danceStyleId) ?? null : null })),
        poster: poster ? { imageUrl: poster.imageUrl } : null,
      };
    },
  },
  {
    name: "preview_schedule_changes",
    title: "預覽課表變更（不會寫入）",
    description:
      "檢查一份課表變更、寫出每一項會做什麼，並回傳確認碼。這一步不會改任何資料。把 summary 和 warnings 原文給老師看，等老師明確說「好／確認」之後，才用一模一樣的 operations 和確認碼呼叫 apply_schedule_changes。有 errors 時先修正再預覽。",
    inputSchema: { type: "object", required: ["operations"], properties: { operations: operationsJson } },
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async (ctx, args) => {
      const { operations } = planSchema.parse(args);
      return previewPlan(ctx, operations);
    },
  },
  {
    name: "apply_schedule_changes",
    title: "套用課表變更",
    description:
      "真的寫入課表。只能在老師看過 preview_schedule_changes 的結果、明確同意之後呼叫；operations 必須和預覽時完全相同，並帶上預覽回傳的 confirmationToken（30 分鐘內有效）。套用前會整份再驗一次，有任何一項不行就全部不寫。",
    inputSchema: {
      type: "object",
      required: ["operations", "confirmationToken"],
      properties: {
        operations: operationsJson,
        confirmationToken: { type: "string", description: "preview_schedule_changes 回傳的確認碼" },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    run: async (ctx, args) => {
      const { operations, confirmationToken } = planSchema.extend({ confirmationToken: z.string().min(1) }).parse(args);
      return applyPlan(ctx, operations, confirmationToken);
    },
  },
];

export const SERVER_INSTRUCTIONS = `你連到的是 Googoocard（舞蹈教室管理系統）裡一間教室的課表。老師多半不熟技術，請用繁體中文、白話溝通。

課表有兩種東西：
1. 課程時段（period）：會點名、扣課卡的正式課（例如初階課、中階課）。只能加在 get_classroom 列出的既有課程上（add_period）；找不到對應的課程就告訴老師先在 Googoocard 建課，不要硬塞成事件。
2. 課表事件（event）：體驗課、練習、Party、停課、外部活動、公告——不點名、不扣卡，只是讓學生知道。

建議流程（例如老師給你一張月課表海報）：
1. get_classroom 拿舞種、分部、課程 id；list_schedule 看那個月已經有什麼，不要重複新增。
2. 對照海報：正式課 → add_period；其他 → add_event。停課 → add_event kind=closed（有舞種就填 danceStyleId），那天原本排好、不上的課用 delete_period 刪掉。
3. preview_schedule_changes，把 summary、warnings 原文列給老師看，問「這樣可以嗎？」。
4. 老師明確同意後，用同一份 operations 和 confirmationToken 呼叫 apply_schedule_changes，回報結果。
看不清楚、不確定的（日期、時間、是哪一堂課）一定先問老師，不要猜。所有日期時間都是台北時間。`;
