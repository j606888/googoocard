import { isMockLiff } from "@/lib/liffClient";

const OA_ID = process.env.NEXT_PUBLIC_LINE_OA_ID ?? "";

/** The official account's id (`@xxx`), or a fake one inside the LINE simulator; "" when unset. */
export function lineOaId(): string {
  return OA_ID || (isMockLiff() ? "@googoocard-mock" : "");
}

/**
 * What the check-in done page pre-fills in the official account's chat. Sending it
 * makes the bot reply with today's 簽到卡 (src/service/lineBot.ts) — a free reply,
 * and the chat now has the student in it, so the menu is there next time.
 */
export const CHECKIN_RECEIPT_TEXT = "我簽到了 ✅";

/**
 * Deep link straight into the official account's chat (where the rich menu lives),
 * optionally with `text` pre-filled (the student still taps send). For someone who
 * isn't a friend yet LINE asks them to add it first. null when the OA id is unset.
 */
export function lineOaChatUrl(text?: string): string | null {
  const id = lineOaId();
  if (!id) return null;
  const base = `https://line.me/R/oaMessage/${encodeURIComponent(id)}/`;
  return text ? `${base}?${encodeURIComponent(text)}` : base;
}

/** The add-friend / profile page. null when the OA id is unset. */
export function lineOaAddFriendUrl(): string | null {
  const id = lineOaId();
  return id ? `https://line.me/R/ti/p/${encodeURIComponent(id)}` : null;
}
