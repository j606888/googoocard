import prisma from "@/lib/prisma";
import { isAdminRole } from "@/lib/roles";
import { addDaysToDateKey, parseTaipeiDateRange, toTaipeiDateKey, toTaipeiTime } from "@/lib/taipei-date";
import { notifyMembers } from "@/service/push";

/**
 * 「昨天還沒點名」（ATTENDANCE_OVERDUE）：每天早上 9 點（vercel.json 的 attendance-overdue 排程），
 * 台北時間昨天結束、到現在還沒點名的時段，每間教室彙整成一則推給管理員。
 * 每個時段只算一次（LessonPeriod.overdueReminderSentAt 先搶再發），排程重送不會重複。
 * 手動結束的課、封存教室不算。只看昨天：排程停過一天，前天的不會補推。**永遠不 throw**（notifyMembers）。
 */
export async function sendAttendanceOverdue(now: Date) {
  const yesterday = addDaysToDateKey(toTaipeiDateKey(now), -1);
  const { start, end } = parseTaipeiDateRange(yesterday);
  const periods = await prisma.lessonPeriod.findMany({
    where: {
      attendanceTakenAt: null,
      overdueReminderSentAt: null,
      endTime: { gte: start, lt: end },
      lesson: { endedAt: null, classroom: { deletedAt: null } },
    },
    orderBy: { startTime: "asc" },
    select: { id: true, startTime: true, lesson: { select: { id: true, name: true, classroomId: true } } },
  });

  const byClassroom = new Map<number, typeof periods>();
  for (const period of periods) {
    const { count } = await prisma.lessonPeriod.updateMany({
      where: { id: period.id, overdueReminderSentAt: null },
      data: { overdueReminderSentAt: now },
    });
    if (count !== 1) continue;
    const list = byClassroom.get(period.lesson.classroomId) ?? [];
    list.push(period);
    byClassroom.set(period.lesson.classroomId, list);
  }

  for (const [classroomId, list] of byClassroom) {
    const admins = await prisma.membership.findMany({
      where: { classroomId },
      select: { userId: true, role: true },
    });
    const names = list.map((p) => `${p.lesson.name} ${toTaipeiTime(p.startTime)}`);
    await notifyMembers(
      classroomId,
      admins.filter((m) => isAdminRole(m.role)).map((m) => m.userId),
      {
        type: "ATTENDANCE_OVERDUE",
        title: `昨天有 ${list.length} 堂還沒點名`,
        body: names.join("、"),
        path:
          list.length === 1
            ? `/lessons/${list[0].lesson.id}/periods/${list[0].id}/check`
            : "/today",
      }
    );
  }
  return { periods: [...byClassroom.values()].reduce((n, l) => n + l.length, 0), classrooms: byClassroom.size };
}
