import prisma from "@/lib/prisma";
import { generateAppToken } from "@/lib/auth";
import { ApiError } from "@/lib/apiError";

/**
 * 同一個人可以是老師也是學生。連結放在 `User.lineUserId`：老師帳號 ↔ 自己的 LINE，
 * 而學生身分就是 `Student.lineUserId`。連過之後，用 LINE 或老師帳號登入都拿得到兩種身分
 * （等於 LINE 也能登入這個老師帳號，跟 Google／Apple 一樣）。
 */
export async function linkLineToUser(userId: number, lineUserId: string) {
  const other = await prisma.user.findFirst({
    where: { lineUserId, id: { not: userId } },
    select: { id: true },
  });
  if (other) throw new ApiError(409, "LINE_TAKEN", "This LINE account is linked to another user");
  await prisma.user.update({ where: { id: userId }, data: { lineUserId } });
}

/** The teacher token of the account linked to this LINE, if it still teaches anywhere. */
export async function teacherTokenForLine(lineUserId: string): Promise<string | null> {
  const user = await prisma.user.findFirst({
    where: { lineUserId, deletedAt: null },
    select: {
      id: true,
      currentClassroomId: true,
      memberships: {
        where: { classroom: { deletedAt: null } },
        select: { classroomId: true },
        orderBy: { id: "asc" },
      },
    },
  });
  if (!user || user.memberships.length === 0) return null;
  // The App's token follows `currentClassroomId`, so it has to point somewhere live.
  if (!user.memberships.some((m) => m.classroomId === user.currentClassroomId)) {
    await prisma.user.update({
      where: { id: user.id },
      data: { currentClassroomId: user.memberships[0].classroomId },
    });
  }
  return generateAppToken(user.id);
}
