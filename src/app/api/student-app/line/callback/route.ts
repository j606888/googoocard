import { publicApiRoute } from "@/lib/apiRoute";
import { verifyIdToken } from "@/lib/line";
import { exchangeLineCode, lineCallbackUrl } from "@/lib/lineLogin";
import { readLoginState, signLoginGrant } from "@/lib/studentToken";

const backToApp = (params: Record<string, string>) =>
  new Response(null, {
    status: 302,
    headers: { Location: `googoocard://line-login?${new URLSearchParams(params)}` },
  });

// LINE 登入完回到這裡。網址裡只放兩分鐘內有效、還要配 App 手上 verifier 的 grant，
// 真正的 token 由 App 用 POST /api/student-app/session 換。
export const GET = publicApiRoute(async ({ request }) => {
  const query = new URL(request.url).searchParams;
  const challenge = readLoginState(query.get("state") ?? "");
  if (!challenge) return backToApp({ error: "expired" });

  const code = query.get("code");
  // 使用者在 LINE 的畫面按了取消
  if (!code) return backToApp({ error: query.get("error") === "access_denied" ? "canceled" : "failed" });

  const idToken = await exchangeLineCode(code, lineCallbackUrl(request));
  const verified = idToken ? await verifyIdToken(idToken) : null;
  if (!verified) return backToApp({ error: "failed" });

  const { userId: lineUserId, name, picture } = verified;
  return backToApp({ grant: signLoginGrant({ lineUserId, name, picture }, challenge) });
});
