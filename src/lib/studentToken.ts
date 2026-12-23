import crypto from "crypto";
import jwt from "jsonwebtoken";

/**
 * 學生在 Googoocard App 裡的身分（老師端 App 的 token 見 src/lib/auth.ts，兩者互不通用）。
 *
 * 學生沒有 User 帳號，身分就是 LINE userId。App 用 LINE 登入後拿到的是我們自己簽的
 * token，`verifyIdToken()`（src/lib/line.ts）把它當成 LIFF ID token 的另一種來源，
 * 所以所有 `/api/liff/*` 不用改就能給 App 用。token 只說「你是哪個 LINE 帳號」；
 * 能看哪個學生仍由每個請求比對 `Student.lineUserId`，解除綁定立刻生效。
 *
 * 三種 JWT 用 audience 分開，不能互相頂替，也不能拿老師的 token 來用。
 */
export const STUDENT_TOKEN_PREFIX = "gcs.";

const TOKEN_AUDIENCE = "student-app";
const STATE_AUDIENCE = "student-app-login-state";
const GRANT_AUDIENCE = "student-app-login-grant";

export type StudentIdentity = { lineUserId: string; name?: string; picture?: string };

const secret = () => process.env.JWT_SECRET!;

function sign(payload: object, audience: string, expiresIn: "30d" | "10m" | "2m") {
  return jwt.sign(payload, secret(), { algorithm: "HS256", audience, expiresIn });
}

function verify(token: string, audience: string): Record<string, unknown> | null {
  try {
    const payload = jwt.verify(token, secret(), { algorithms: ["HS256"], audience });
    return typeof payload === "string" ? null : payload;
  } catch {
    return null;
  }
}

const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);

function toIdentity(payload: Record<string, unknown> | null): StudentIdentity | null {
  const lineUserId = text(payload?.lineUserId);
  if (!lineUserId) return null;
  return { lineUserId, name: text(payload?.name), picture: text(payload?.picture) };
}

export function generateStudentToken({ lineUserId, name, picture }: StudentIdentity): string {
  return STUDENT_TOKEN_PREFIX + sign({ lineUserId, name, picture }, TOKEN_AUDIENCE, "30d");
}

export function verifyStudentToken(token: string): StudentIdentity | null {
  if (!token.startsWith(STUDENT_TOKEN_PREFIX)) return null;
  return toIdentity(verify(token.slice(STUDENT_TOKEN_PREFIX.length), TOKEN_AUDIENCE));
}

// ── LINE 登入途中 ──────────────────────────────────────────────
// App 先產生一組 verifier，只把它的 SHA-256（challenge）交給瀏覽器走完 LINE 登入；
// 最後換 token 時才拿出 verifier。別的 App 就算搶到 googoocard:// 的回跳也換不到 token。

/** base64url(SHA-256) is always 43 characters. */
export const isLoginChallenge = (value: string) => /^[A-Za-z0-9_-]{43}$/.test(value);

export const signLoginState = (challenge: string) => sign({ challenge }, STATE_AUDIENCE, "10m");

export const readLoginState = (state: string) => text(verify(state, STATE_AUDIENCE)?.challenge) ?? null;

export const signLoginGrant = (identity: StudentIdentity, challenge: string) =>
  sign({ ...identity, challenge }, GRANT_AUDIENCE, "2m");

export function redeemLoginGrant(grant: string, verifier: string): StudentIdentity | null {
  const payload = verify(grant, GRANT_AUDIENCE);
  const challenge = text(payload?.challenge);
  if (!challenge) return null;
  const actual = crypto.createHash("sha256").update(verifier).digest("base64url");
  return actual === challenge ? toIdentity(payload) : null;
}
