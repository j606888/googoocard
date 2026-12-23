import { NextResponse } from "next/server";
import { ApiError } from "@/lib/apiError";
import { publicApiRoute } from "@/lib/apiRoute";
import { isLineLoginConfigured, lineAuthorizeUrl, lineCallbackUrl } from "@/lib/lineLogin";
import { isLoginChallenge, signLoginState } from "@/lib/studentToken";

// 學生在 App 按「用 LINE 登入」：App 開系統的登入視窗到這裡，再轉去 LINE。
export const GET = publicApiRoute(async ({ request }) => {
  const challenge = new URL(request.url).searchParams.get("challenge") ?? "";
  if (!isLoginChallenge(challenge)) throw new ApiError(400, "INVALID_CHALLENGE", "Invalid challenge");
  if (!isLineLoginConfigured()) {
    throw new ApiError(503, "LINE_LOGIN_NOT_CONFIGURED", "LINE login is not configured");
  }
  return NextResponse.redirect(lineAuthorizeUrl(lineCallbackUrl(request), signLoginState(challenge)));
});
