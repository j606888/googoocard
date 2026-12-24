import { z } from "zod";
import { apiRoute, parseBody, parseId } from "@/lib/apiRoute";
import { positiveInt } from "@/lib/schemas";
import { renewEnrollments } from "@/service/termEnrollment";

const schema = z.object({ studentIds: z.array(positiveInt).min(1).max(200) });

// 一鍵續報：上一期報整期的人，挑好一次登記到這一期（都還沒收錢）。
export const POST = apiRoute<{ id: string }>(async ({ request, params, userId, classroomId }) => {
  const { studentIds } = await parseBody(request, schema);
  return renewEnrollments({ lessonId: parseId(params.id, "lesson id"), classroomId, userId, studentIds });
});
