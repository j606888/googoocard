import { z } from "zod";
import { ApiError } from "@/lib/apiError";
import { parseBody, publicApiRoute } from "@/lib/apiRoute";
import { generateStudentToken, redeemLoginGrant } from "@/lib/studentToken";

const schema = z.object({ grant: z.string().min(1), verifier: z.string().min(43).max(128) });

// LINE 登入的最後一步：grant＋verifier 換學生 token。
export const POST = publicApiRoute(async ({ request }) => {
  const { grant, verifier } = await parseBody(request, schema);
  const identity = redeemLoginGrant(grant, verifier);
  if (!identity) throw new ApiError(401, "INVALID_GRANT", "Login expired, please try again");
  return { token: generateStudentToken(identity) };
});
