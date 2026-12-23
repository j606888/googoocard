import { z } from "zod";
import { ApiError } from "@/lib/apiError";
import { parseBody, publicApiRoute } from "@/lib/apiRoute";
import { generateStudentToken, redeemLoginGrant } from "@/lib/studentToken";
import { teacherTokenForLine } from "@/service/studentApp";

const schema = z.object({ grant: z.string().min(1), verifier: z.string().min(43).max(128) });

// LINE 登入的最後一步：grant＋verifier 換學生 token。這個 LINE 連過老師帳號的話，
// 老師的 token 一起給，App 就能直接切換身分。
export const POST = publicApiRoute(async ({ request }) => {
  const { grant, verifier } = await parseBody(request, schema);
  const identity = redeemLoginGrant(grant, verifier);
  if (!identity) throw new ApiError(401, "INVALID_GRANT", "Login expired, please try again");
  return {
    token: generateStudentToken(identity),
    teacherToken: await teacherTokenForLine(identity.lineUserId),
  };
});
