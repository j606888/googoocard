import prisma from "@/lib/prisma";
import { notFound } from "@/lib/apiError";
import { sessionRoute, parseId } from "@/lib/apiRoute";
import { createAuthSession } from "@/lib/auth";

type Params = { id: string };

/**
 * 還原刪除（封存）的教室並切過去。只有擁有者可以；成員、學生、課卡都還在，一起回來。
 * 門口的簽到 QR 在刪除時就作廢了，要重新印（`checkinKey` 在打開簽到 QR 頁時重建）。
 * 學生提醒關回去：隔了一陣子的名單不能一還原就發出去。
 */
export const POST = sessionRoute<Params>(async ({ params, userId }) => {
  const classroomId = parseId(params.id, "classroom id");
  const { count } = await prisma.classroom.updateMany({
    where: { id: classroomId, deletedAt: { not: null }, memberships: { some: { userId, role: "owner" } } },
    data: { deletedAt: null, renewalReminderEnabled: false, expiryReminderEnabled: false },
  });
  if (count === 0) throw notFound("Classroom");

  await prisma.user.update({ where: { id: userId }, data: { currentClassroomId: classroomId } });
  await createAuthSession(userId, classroomId);
  return { classroomId };
});
