import { z } from "zod";
import { apiRoute, parseBody } from "@/lib/apiRoute";
import { receiveCards, undoReceiveCards } from "@/service/cardHandover";

const ids = z.array(z.number().int().positive()).min(1).max(200);

// 代收的課卡錢收到了（POST）／按錯了改回來（DELETE）。規則在 src/service/cardHandover.ts。
export const POST = apiRoute(async ({ request, classroomId, userId, role }) => {
  const body = await parseBody(request, z.object({ studentCardIds: ids, toUserId: z.number().int().positive() }));
  return receiveCards({ classroomId, userId, role }, body.studentCardIds, body.toUserId);
});

export const DELETE = apiRoute(async ({ request, classroomId, userId, role }) => {
  const body = await parseBody(request, z.object({ studentCardIds: ids }));
  return undoReceiveCards({ classroomId, userId, role }, body.studentCardIds);
});
