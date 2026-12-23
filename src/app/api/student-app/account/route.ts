import prisma from "@/lib/prisma";
import { ApiError } from "@/lib/apiError";
import { publicApiRoute } from "@/lib/apiRoute";
import { revokeAppleToken } from "@/lib/appleAuth";
import { bearerToken } from "@/lib/liffAuth";
import { APPLE_IDENTITY_PREFIX, isAppleIdentity } from "@/lib/studentIdentity";
import { verifyStudentToken } from "@/lib/studentToken";
import { deleteStudentAccount } from "@/service/lineBinding";

// 學生在 App 刪除自己的帳號。連著的老師帳號不動（那個走 DELETE /api/me），只是不再連在一起。
export const DELETE = publicApiRoute(async ({ request }) => {
  const student = verifyStudentToken(bearerToken(request));
  if (!student) throw new ApiError(401, "UNAUTHORIZED", "Student token required");
  const identity = student.lineUserId;

  const apple = await prisma.studentAppleAccount.findUnique({ where: { identity } });
  await deleteStudentAccount(identity);

  // 同一個 Apple 帳號也是老師的登入方式時不撤銷：Apple 是整個 App 一起撤的。
  const teacher =
    isAppleIdentity(identity) &&
    (await prisma.user.count({ where: { appleSub: identity.slice(APPLE_IDENTITY_PREFIX.length), deletedAt: null } })) > 0;
  if (apple && !teacher) await revokeAppleToken(apple.refreshToken, apple.clientId);
  return { ok: true };
});
