import { z } from "zod";
import { apiRoute, parseBody } from "@/lib/apiRoute";
import { receiveMoney, undoReceiveMoney } from "@/service/cardHandover";

const ids = z.array(z.number().int().positive()).max(200).default([]);
const money = z.object({ studentCardIds: ids, dropInIds: ids, enrollmentIds: ids });
const notEmpty = (b: z.infer<typeof money>) => b.studentCardIds.length + b.dropInIds.length + b.enrollmentIds.length > 0;

// 代收的錢（課卡／單堂／整期）收到了（POST）／按錯了改回來（DELETE）。規則在 src/service/cardHandover.ts。
export const POST = apiRoute(async ({ request, classroomId, userId, role }) => {
  const { toUserId, fromOtherKeeper, ...body } = await parseBody(
    request,
    money.extend({ toUserId: z.number().int().positive(), fromOtherKeeper: z.boolean().default(false) }).refine(notEmpty)
  );
  return receiveMoney({ classroomId, userId, role }, body, toUserId, fromOtherKeeper);
});

export const DELETE = apiRoute(async ({ request, classroomId, userId, role }) => {
  const body = await parseBody(request, money.refine(notEmpty));
  return undoReceiveMoney({ classroomId, userId, role }, body);
});
