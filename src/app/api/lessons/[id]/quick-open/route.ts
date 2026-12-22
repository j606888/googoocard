import { z } from "zod";
import { apiRoute, parseBody, parseId } from "@/lib/apiRoute";
import { notFound } from "@/lib/apiError";
import { findLessonInClassroom } from "@/lib/authz";
import { QUICK_OPEN_MAX_WEEKS, quickOpenLesson } from "@/service/usualLessons";

const quickOpenSchema = z.object({
  /** 上次那堂：照它的時間開。 */
  fromPeriodId: z.number().int().positive(),
  /** 1 = 只開今天；QUICK_OPEN_MAX_WEEKS = 之後每週都開（含今天）。 */
  weeks: z.union([z.literal(1), z.literal(QUICK_OPEN_MAX_WEEKS)]),
});

/** 今天頁的一鍵照上次開課。回傳今天那堂的 periodId，前端直接帶去點名。 */
export const POST = apiRoute<{ id: string }>(async ({ request, params, classroomId }) => {
  const lessonId = parseId(params.id, "lesson id");
  if (!(await findLessonInClassroom(lessonId, classroomId))) throw notFound("Lesson");
  const body = await parseBody(request, quickOpenSchema);
  return quickOpenLesson(classroomId, lessonId, body, new Date());
});
