import { apiRoute, parseBody, parseQuery } from "@/lib/apiRoute";
import { createScheduleEventSchema, scheduleEventRangeSchema } from "@/lib/schemas";
import { closedConflicts, createScheduleEvent, listScheduleEvents } from "@/service/scheduleEvents";

// 課表事件（體驗課／練習／Party／停課／活動／公告）— 老師行事曆用。學生看的在 /api/liff/schedule。
export const GET = apiRoute(async ({ request, classroomId }) => {
  const { from, to } = parseQuery(request, scheduleEventRangeSchema);
  return { events: await listScheduleEvents(classroomId, from, to) };
});

// 新增後回 `conflicts`：停課那幾天還排著的課程時段，讓老師決定要不要刪（停課自己不刪任何東西）。
export const POST = apiRoute(async ({ request, classroomId }) => {
  const input = await parseBody(request, createScheduleEventSchema);
  const event = await createScheduleEvent(classroomId, input);
  return { event, conflicts: await closedConflicts(classroomId, event) };
});
