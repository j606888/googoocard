import { z } from "zod";
import { ApiError } from "@/lib/apiError";
import { parseBody, publicApiRoute } from "@/lib/apiRoute";
import { bearerToken, resolveOwnedStudent } from "@/lib/liffAuth";
import { positiveInt } from "@/lib/schemas";
import { setStudentPlan } from "@/service/studentPlan";

const schema = z.object({ studentId: positiveInt, periodId: positiveInt, coming: z.boolean() });

// 學生在課表上按「我會去」或整期「請假」（src/service/studentPlan.ts）。身分是 LIFF ID token。
export const POST = publicApiRoute(async ({ request }) => {
  const { studentId, periodId, coming } = await parseBody(request, schema);
  const resolved = await resolveOwnedStudent(bearerToken(request), studentId);
  if (!resolved.ok) throw new ApiError(resolved.status, resolved.error);
  return { plan: await setStudentPlan(resolved.student, periodId, coming) };
});
