import { apiRoute, parseBody, parseId } from "@/lib/apiRoute";
import { cardValiditySchema } from "@/lib/schemas";
import { setCardValidity } from "@/service/cardExpiry";

// 老師改一張卡的使用期限；因為到期停用的卡，延長後就恢復可用（src/service/cardExpiry.ts）。
export const PUT = apiRoute<{ id: string; studentCardId: string }>(async ({ request, params, classroomId }) => {
  const { validUntil } = await parseBody(request, cardValiditySchema);
  await setCardValidity({
    studentId: parseId(params.id, "student id"),
    studentCardId: parseId(params.studentCardId, "student card id"),
    classroomId,
    validUntil,
  });
  return { ok: true };
});
