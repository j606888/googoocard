import { z } from "zod";
import { ApiError } from "@/lib/apiError";
import { parseBody, publicApiRoute } from "@/lib/apiRoute";
import { bearerToken, resolveOwnedStudent } from "@/lib/liffAuth";
import { positiveInt } from "@/lib/schemas";
import { selfEnroll } from "@/service/studentPlan";

const schema = z.object({ studentId: positiveInt, lessonId: positiveInt });

// 學生自己報整期（只有開了 Lesson.termSelfEnroll 的課）。價錢照課程定價，學生不能帶。
export const POST = publicApiRoute(async ({ request }) => {
  const { studentId, lessonId } = await parseBody(request, schema);
  const resolved = await resolveOwnedStudent(bearerToken(request), studentId);
  if (!resolved.ok) throw new ApiError(resolved.status, resolved.error);
  return selfEnroll(resolved.student, lessonId);
});
