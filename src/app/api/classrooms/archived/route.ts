import prisma from "@/lib/prisma";
import { sessionRoute } from "@/lib/apiRoute";

/** 我刪除過、還能救回來的教室（只有擁有者看得到）。 */
export const GET = sessionRoute(async ({ userId }) => {
  const memberships = await prisma.membership.findMany({
    where: { userId, role: "owner", classroom: { deletedAt: { not: null } } },
    orderBy: { classroom: { deletedAt: "desc" } },
    select: { classroom: { select: { id: true, name: true, deletedAt: true, _count: { select: { students: true } } } } },
  });
  return memberships.map(({ classroom: { _count, ...classroom } }) => ({ ...classroom, students: _count.students }));
});
