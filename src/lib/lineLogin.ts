// LINE 登入（網頁授權碼流程），給學生在 App 裡登入用。跟 LIFF 同一個 LINE Login channel，
// 所以拿到的 userId 和 LIFF、官方帳號的一樣，已經綁定的學生一登入就接上。
// 要在 LINE Developers 的這個 channel 登記 callback：<網站>/api/student-app/line/callback

const channelId = () => process.env.LINE_LOGIN_CHANNEL_ID ?? "";
const channelSecret = () => process.env.LINE_LOGIN_CHANNEL_SECRET ?? "";

export const isLineLoginConfigured = () => !!channelId() && !!channelSecret();

export const lineCallbackUrl = (request: Request) =>
  new URL("/api/student-app/line/callback", request.url).toString();

export function lineAuthorizeUrl(redirectUri: string, state: string): string {
  const url = new URL("https://access.line.me/oauth2/v2.1/authorize");
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: channelId(),
    redirect_uri: redirectUri,
    state,
    scope: "openid profile",
  }).toString();
  return url.toString();
}

/** Authorization code → LINE ID token (still to be verified with `verifyIdToken`). */
export async function exchangeLineCode(code: string, redirectUri: string): Promise<string | null> {
  try {
    const res = await fetch("https://api.line.me/oauth2/v2.1/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        client_id: channelId(),
        client_secret: channelSecret(),
      }),
    });
    if (!res.ok) {
      console.error(`[line-login] token exchange failed: ${res.status}`);
      return null;
    }
    const body = (await res.json()) as { id_token?: string };
    return body.id_token ?? null;
  } catch (e) {
    console.error("[line-login] token exchange threw", e);
    return null;
  }
}
