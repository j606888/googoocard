import prisma from "@/lib/prisma";
import { isAdminRole } from "@/lib/roles";
import { parseTaipeiDateRange, toTaipeiDateKey } from "@/lib/taipei-date";

/**
 * 今天頁那一行「其他教室今天」：我在別間教室今天還沒下課的課。管理的教室看全部，
 * 其他的只看自己教的／協助的。每間只給下一堂和總數，沒課的教室不列。
 */
export async function getOtherClassroomsToday(userId: number, currentClassroomId: number | undefined, now = new Date()) {
  const { end } = parseTaipeiDateRange(toTaipeiDateKey(now));
  const memberships = await prisma.membership.findMany({
    where: { userId, classroomId: { not: currentClassroomId ?? -1 }, classroom: { deletedAt: null } },
    select: { role: true, classroomId: true, classroom: { select: { name: true } } },
  });
  if (memberships.length === 0) return [];

  const periods = await prisma.lessonPeriod.findMany({
    where: {
      endTime: { gt: now },
      startTime: { lt: end },
      lesson: {
        endedAt: null,
        OR: memberships.map(({ classroomId, role }) => ({
          classroomId,
          ...(isAdminRole(role)
            ? {}
            : {
                OR: [
                  { teachers: { some: { teacher: { userId } } } },
                  { assistants: { some: { teacher: { userId } } } },
                ],
              }),
        })),
      },
    },
    orderBy: [{ startTime: "asc" }, { id: "asc" }],
    select: { startTime: true, lesson: { select: { name: true, classroomId: true } } },
  });

  return memberships
    .flatMap(({ classroomId, classroom }) => {
      const own = periods.filter((p) => p.lesson.classroomId === classroomId);
      return own.length === 0
        ? []
        : [{ classroomId, classroomName: classroom.name, startTime: own[0].startTime, lessonName: own[0].lesson.name, count: own.length }];
    })
    .sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
}
