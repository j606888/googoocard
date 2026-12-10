import prisma from "@/lib/prisma";
import { toTaipeiDateTimeLabel } from "@/lib/taipei-date";
import { notifyMembers } from "@/service/push";

/** 這堂課目前的老師與小幫手（Teacher id）。在改之前先抓一份，改完交給 notifyLessonAssigned。 */
export async function lessonStaff(lessonId: number) {
  const [teachers, assistants] = await Promise.all([
    prisma.lessonTeacher.findMany({ where: { lessonId }, select: { teacherId: true } }),
    prisma.lessonAssistant.findMany({ where: { lessonId }, select: { teacherId: true } }),
  ]);
  return {
    teacherIds: teachers.map((t) => t.teacherId),
    assistantIds: assistants.map((a) => a.teacherId),
  };
}

/**
 * 排課通知（LESSON_ASSIGNED）：新排進這堂課當老師或小幫手的人，推一則給他。
 * 原本就在的人（老師↔小幫手互換也算新排進去）、沒帳號的外師、自己排自己都不推。
 * 只在新增／編輯課程時呼叫；翻新精靈整理舊課、改已結束或沒有之後時段的課不推。**永遠不 throw**（notifyMembers）。
 */
export async function notifyLessonAssigned(
  lessonId: number,
  before: { teacherIds: number[]; assistantIds: number[] },
  actorUserId: number
): Promise<void> {
  try {
    const after = await lessonStaff(lessonId);
    const added = (now: number[], was: number[]) => now.filter((id) => !was.includes(id));
    const newTeachers = added(after.teacherIds, before.teacherIds);
    const newAssistants = added(after.assistantIds, before.assistantIds);
    if (newTeachers.length === 0 && newAssistants.length === 0) return;

    const lesson = await prisma.lesson.findUniqueOrThrow({
      where: { id: lessonId },
      select: {
        name: true,
        classroomId: true,
        endedAt: true,
        location: { select: { name: true } },
        periods: {
          where: { startTime: { gt: new Date() } },
          orderBy: { startTime: "asc" },
          take: 1,
          select: { startTime: true },
        },
      },
    });
    const next = lesson.periods[0];
    // 回頭修正舊課（已結束、或沒有之後的時段）的老師歸屬不推——那不是「被排課」。
    // 新開的課還沒排時段時照推。
    const isNew = before.teacherIds.length === 0 && before.assistantIds.length === 0;
    if (lesson.endedAt || (!next && !isNew)) return;
    const details = [
      next ? `下一堂 ${toTaipeiDateTimeLabel(next.startTime)}` : null,
      lesson.location?.name,
    ].filter(Boolean);

    for (const [teacherIds, as] of [
      [newTeachers, "老師"],
      [newAssistants, "小幫手"],
    ] as const) {
      if (teacherIds.length === 0) continue;
      const people = await prisma.teacher.findMany({
        where: { id: { in: [...teacherIds] }, userId: { not: null } },
        select: { userId: true },
      });
      const userIds = people.map((p) => p.userId!).filter((id) => id !== actorUserId);
      await notifyMembers(lesson.classroomId, userIds, {
        type: "LESSON_ASSIGNED",
        title: `你被排進「${lesson.name}」當${as}`,
        body: details.length > 0 ? details.join(" · ") : "還沒有排時段",
        path: `/lessons/${lessonId}`,
      });
    }
  } catch (error) {
    console.error("[push] notifyLessonAssigned failed", error);
  }
}
