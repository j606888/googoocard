import { apiRoute, parseBody, parseId } from "@/lib/apiRoute";
import { updateScheduleEventSchema } from "@/lib/schemas";
import { closedConflicts, deleteScheduleEvent, updateScheduleEvent } from "@/service/scheduleEvents";

export const PATCH = apiRoute<{ id: string }>(async ({ request, params, classroomId }) => {
  const patch = await parseBody(request, updateScheduleEventSchema);
  const event = await updateScheduleEvent(parseId(params.id), classroomId, patch);
  return { event, conflicts: await closedConflicts(classroomId, event) };
});

export const DELETE = apiRoute<{ id: string }>(async ({ params, classroomId }) => {
  await deleteScheduleEvent(parseId(params.id), classroomId);
  return { success: true };
});
