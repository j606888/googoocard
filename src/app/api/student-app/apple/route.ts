import { z } from "zod";
import prisma from "@/lib/prisma";
import { ApiError } from "@/lib/apiError";
import { parseBody, publicApiRoute } from "@/lib/apiRoute";
import { exchangeAppleCode } from "@/lib/appleAuth";
import { verifyAppleSubject } from "@/lib/oauth";
import { appleIdentity } from "@/lib/studentIdentity";
import { generateStudentToken } from "@/lib/studentToken";
import { teacherTokenForLine } from "@/service/studentApp";

const schema = z.object({
  idToken: z.string().min(1),
  /** Apple 只在第一次授權時給，登記時帶進暱稱欄。 */
  name: z.string().trim().max(30).optional(),
  code: z.string().optional(),
});

// 沒有 LINE 的學生在 App 用 Apple 登入（App Store 4.8：有 LINE 登入就要有這個）。
// 跟 LINE 登入換到同一種學生 token，只是身分是 apple:<sub>（src/lib/studentIdentity.ts）。
export const POST = publicApiRoute(async ({ request }) => {
  const { idToken, name, code } = await parseBody(request, schema);
  const verified = await verifyAppleSubject(idToken);
  if (!verified) throw new ApiError(401, "INVALID_ID_TOKEN", "Invalid ID token");

  const identity = appleIdentity(verified.sub);
  const refreshToken = code ? await exchangeAppleCode(code, verified.audience) : null;
  if (refreshToken) {
    const data = { refreshToken, clientId: verified.audience };
    await prisma.studentAppleAccount.upsert({ where: { identity }, create: { identity, ...data }, update: data });
  }
  return {
    token: generateStudentToken({ lineUserId: identity, name: name || undefined }),
    teacherToken: await teacherTokenForLine(identity),
  };
});
