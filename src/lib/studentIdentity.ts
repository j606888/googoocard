/**
 * 學生的登入身分存在 `Student.lineUserId`（還有 LineAccount、StudentPushToken 的同名欄位）。
 * 大多是 LINE userId（`U…`）；沒有 LINE、在 App 用 Apple 登入的人是 `apple:<sub>`。
 * 兩種共用同一個欄位，「這個學生是不是你的」的檢查才只有一套；要真的打 LINE API 的地方
 * 用 `isAppleIdentity()` 擋掉。一位學生只有一種登入。
 *
 * Shared by server and client — no server-only imports here.
 */
export const APPLE_IDENTITY_PREFIX = "apple:";

export const appleIdentity = (sub: string) => `${APPLE_IDENTITY_PREFIX}${sub}`;

export const isAppleIdentity = (id: string | null | undefined): boolean =>
  !!id && id.startsWith(APPLE_IDENTITY_PREFIX);
