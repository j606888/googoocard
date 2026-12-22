import { z } from "zod";
import { findLessonInClassroom } from "@/lib/authz";
import { addLessonPeriods } from "@/service/lesson";
import { apiRoute, parseBody, parseId } from "@/lib/apiRoute";
import { ApiError } from "@/lib/apiError";
import { periodTimesSchema } from "@/lib/schemas";

// One period ({ startTime, endTime }) or several at once ({ periods: [...] },
// the list's "一次排 4 週").
const createPeriodsSchema = z.union([
  z.object({ periods: z.array(periodTimesSchema).min(1).max(12) }),
  periodTimesSchema.transform((period) => ({ periods: [period] })),
]);

export const POST = apiRoute<{ id: string }>(async ({ request, params, classroomId }) => {
  const lessonId = parseId(params.id, "lesson id");
  if (!(await findLessonInClassroom(lessonId, classroomId))) {
    throw new ApiError(404, "NOT_FOUND", "Lesson not found");
  }
  const { periods } = await parseBody(request, createPeriodsSchema);

  await addLessonPeriods(lessonId, periods);

  return { success: true };
});
