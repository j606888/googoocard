import type { NotificationScope, NotificationType } from "@prisma/client";
import { isAdminRole } from "@/lib/roles";

/**
 * 每一類推播：設定頁的文字、能選哪些範圍、依身分的預設。
 * 網頁 /account 與 App「更多」都從 GET /api/notification-preferences?v=2 拿這份，App 不寫死。
 *
 * - `scoped`：跟學生有關、整間教室都會發生的事——可選「關／我的課／全教室」，
 *   管理員預設全教室、老師與小幫手預設我的課。
 * - `personal`：本來就只發給這堂課的人（或被排課的人），只有開／關（開 = MINE）。
 * - `admin`：只給管理員，只有開／關（開 = ALL）；其他身分看不到這一類。
 */
type Kind = "scoped" | "personal" | "admin";

type Definition = { type: NotificationType; kind: Kind; label: string; hint: string };

/** 設定頁的順序。 */
export const NOTIFICATION_DEFINITIONS: Definition[] = [
  { type: "LESSON_START", kind: "personal", label: "上課前提醒", hint: "我的課開始前 30 分鐘" },
  { type: "ATTENDANCE_DUE", kind: "personal", label: "該點名了", hint: "我的課下課 15 分鐘後還沒點名" },
  { type: "LESSON_ASSIGNED", kind: "personal", label: "排課通知", hint: "有人把我排進一堂課當老師或小幫手" },
  { type: "ATTENDANCE_OVERDUE", kind: "admin", label: "昨天還沒點名", hint: "每天早上 9 點，整間教室昨天沒點名的課" },
  { type: "UNPAID_CARD", kind: "scoped", label: "待確認收款", hint: "學生自助買卡、或簽到時選單堂付費" },
  { type: "UNBOUND_ATTENDANCE", kind: "scoped", label: "出席沒有課卡", hint: "學生自助簽到但沒有可用的課卡" },
  { type: "NEEDS_RENEWAL", kind: "scoped", label: "已經沒卡", hint: "學生的課卡剛用完" },
  { type: "NEW_STUDENT", kind: "scoped", label: "新同學", hint: "學生第一次來上課、自助簽到" },
];

const BY_TYPE = new Map(NOTIFICATION_DEFINITIONS.map((d) => [d.type, d]));

export function definitionOf(type: NotificationType): Definition {
  return BY_TYPE.get(type)!;
}

/** 這個身分能選的範圍；空陣列 = 這個身分看不到這一類。 */
export function scopeOptions(type: NotificationType, role: string): NotificationScope[] {
  switch (definitionOf(type).kind) {
    case "scoped":
      return ["OFF", "MINE", "ALL"];
    case "personal":
      return ["OFF", "MINE"];
    case "admin":
      return isAdminRole(role) ? ["OFF", "ALL"] : [];
  }
}

/** 沒存過偏好時的範圍。 */
export function defaultScope(type: NotificationType, role: string): NotificationScope {
  switch (definitionOf(type).kind) {
    case "scoped":
      return isAdminRole(role) ? "ALL" : "MINE";
    case "personal":
      return "MINE";
    case "admin":
      return isAdminRole(role) ? "ALL" : "OFF";
  }
}

/** 存的值 + 身分 → 實際範圍（存的值這個身分不能選，例如被降成老師，就回到預設）。 */
export function effectiveScope(
  type: NotificationType,
  role: string,
  saved: NotificationScope | undefined
): NotificationScope {
  if (saved && scopeOptions(type, role).includes(saved)) return saved;
  return defaultScope(type, role);
}

/** 舊版 App 的開／關（PUT { type, enabled }）換成範圍：開 = 回到預設，關 = OFF。 */
export function scopeFromEnabled(type: NotificationType, role: string, enabled: boolean): NotificationScope {
  if (!enabled) return "OFF";
  const fallback = defaultScope(type, role);
  return fallback === "OFF" ? (scopeOptions(type, role).find((s) => s !== "OFF") ?? "OFF") : fallback;
}
