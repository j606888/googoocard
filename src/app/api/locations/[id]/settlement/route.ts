import { z } from "zod";
import { apiRoute, parseBody, parseId, parseQuery } from "@/lib/apiRoute";
import { getDaySettlement, lockDaySettlement, unlockDaySettlement } from "@/service/daySettlement";

const date = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);

// 當日結算單：看（GET）、付完鎖住（POST）、解鎖重算（DELETE）。權限與規則在 src/service/daySettlement.ts。
export const GET = apiRoute<{ id: string }>(async ({ request, params, classroomId, userId, role }) => {
  const query = parseQuery(request, z.object({ date: date.optional() }));
  return getDaySettlement(parseId(params.id), { classroomId, userId, role }, query.date);
});

export const POST = apiRoute<{ id: string }>(async ({ request, params, classroomId, userId, role }) => {
  const body = await parseBody(request, z.object({
      date,
      payTotal: z.number().int(),
      pays: z.array(z.object({ teacherId: z.number().int(), amount: z.number().int() })).max(200),
    }));
  return lockDaySettlement(parseId(params.id), { classroomId, userId, role }, body.date, body);
});

export const DELETE = apiRoute<{ id: string }>(async ({ request, params, classroomId, userId, role }) => {
  const body = await parseBody(request, z.object({ date }));
  return unlockDaySettlement(parseId(params.id), { classroomId, userId, role }, body.date);
});
