import { z } from "zod";
import prisma from "@/lib/prisma";
import { ApiError } from "@/lib/apiError";
import { readBearerToken } from "@/lib/auth";
import { parseBody, sessionRoute } from "@/lib/apiRoute";
import { generateStudentToken, verifyStudentToken } from "@/lib/studentToken";
import { linkLineToUser } from "@/service/studentApp";

// 老師帳號 ↔ 自己的 LINE（見 src/service/studentApp.ts）。只收 App 的 bearer：
// 網頁上的程式拿著 cookie 不能換到學生 token。
async function requireBearer() {
  if (!(await readBearerToken())) throw new ApiError(401, "UNAUTHORIZED", "Bearer token required");
}

// 用老師帳號登入後：連過 LINE 就拿到學生 token，沒連過回 null。
export const GET = sessionRoute(async ({ userId }) => {
  await requireBearer();
  const { lineUserId } = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { lineUserId: true },
  });
  return { token: lineUserId ? generateStudentToken({ lineUserId }) : null };
});

const schema = z.object({ studentToken: z.string().min(1) });

// 兩邊的 token 都拿得出來，才證明是同一個人。
export const POST = sessionRoute(async ({ request, userId }) => {
  await requireBearer();
  const identity = verifyStudentToken((await parseBody(request, schema)).studentToken);
  if (!identity) throw new ApiError(401, "INVALID_STUDENT_TOKEN", "Student token required");
  await linkLineToUser(userId, identity.lineUserId);
  return { ok: true };
});

export const DELETE = sessionRoute(async ({ userId }) => {
  await requireBearer();
  await prisma.user.update({ where: { id: userId }, data: { lineUserId: null } });
  return { ok: true };
});
