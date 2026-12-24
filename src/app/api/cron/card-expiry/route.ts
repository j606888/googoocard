import { ApiError } from "@/lib/apiError";
import { publicApiRoute } from "@/lib/apiRoute";
import { cronAuthorized } from "@/lib/cronAuth";
import { expireOverdueCards } from "@/service/cardExpiry";

export const maxDuration = 60;

/** 每天台北 00:10：昨天到期的課卡停用（src/service/cardExpiry.ts）。沒設期限的卡不受影響。 */
export const GET = publicApiRoute(async ({ request }) => {
  if (!cronAuthorized(request)) throw new ApiError(401, "UNAUTHORIZED");
  const expired = await expireOverdueCards(new Date());
  console.log(`[cron] card-expiry: expired=${expired}`);
  return { expired };
});
