import { ApiError } from "@/lib/apiError";
import { publicApiRoute } from "@/lib/apiRoute";
import { bearerToken } from "@/lib/liffAuth";
import { generateStudentToken, verifyStudentToken } from "@/lib/studentToken";

// App 每次打開換一張新的，一個月內有用就不會被登出。只收 App 自己的學生 token：
// LIFF 的 ID token 一小時就過期，不能在這裡換成 30 天的。
export const POST = publicApiRoute(async ({ request }) => {
  const identity = verifyStudentToken(bearerToken(request));
  if (!identity) throw new ApiError(401, "UNAUTHORIZED", "Student token required");
  return { token: generateStudentToken(identity) };
});
