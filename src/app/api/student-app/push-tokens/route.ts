import prisma from "@/lib/prisma";
import { ApiError } from "@/lib/apiError";
import { parseBody, publicApiRoute } from "@/lib/apiRoute";
import { bearerToken } from "@/lib/liffAuth";
import { deletePushTokenSchema, pushTokenSchema } from "@/lib/schemas";
import { verifyStudentToken } from "@/lib/studentToken";

// 學生版的 /api/push-tokens：token 掛在 LINE 帳號上。App 登入後與每次啟動時註冊，登出、解除連結時刪掉。

function requireLineUserId(request: Request): string {
  const identity = verifyStudentToken(bearerToken(request));
  if (!identity) throw new ApiError(401, "UNAUTHORIZED", "Student token required");
  return identity.lineUserId;
}

export const POST = publicApiRoute(async ({ request }) => {
  const lineUserId = requireLineUserId(request);
  const { token, platform } = await parseBody(request, pushTokenSchema);
  await prisma.studentPushToken.upsert({
    where: { token },
    create: { token, platform, lineUserId },
    update: { platform, lineUserId },
  });
  return { ok: true };
});

export const DELETE = publicApiRoute(async ({ request }) => {
  const lineUserId = requireLineUserId(request);
  const { token } = await parseBody(request, deletePushTokenSchema);
  await prisma.studentPushToken.deleteMany({ where: { token, lineUserId } });
  return { ok: true };
});
