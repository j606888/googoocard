import prisma from "@/lib/prisma";
import { ApiError } from "@/lib/apiError";
import { publicApiRoute } from "@/lib/apiRoute";
import { bearerToken } from "@/lib/liffAuth";
import { verifyStudentToken } from "@/lib/studentToken";

// App 的「切換身分」清單：這個 LINE 在哪幾間教室是學生。
export const GET = publicApiRoute(async ({ request }) => {
  const identity = verifyStudentToken(bearerToken(request));
  if (!identity) throw new ApiError(401, "UNAUTHORIZED", "Student token required");
  const students = await prisma.student.findMany({
    where: { lineUserId: identity.lineUserId, archivedAt: null, classroom: { deletedAt: null } },
    select: { id: true, name: true, classroom: { select: { id: true, name: true } } },
    orderBy: { id: "asc" },
  });
  return { students };
});
