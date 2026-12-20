import type { NotificationScope, NotificationType } from "@prisma/client";
import { isAdminRole } from "@/lib/roles";

/**
 * 每一類推播：設定頁的文字與範例、能選哪些範圍、預設。
 * 網頁 /account/notifications 與 App 的通知頁都從 GET /api/notification-preferences?v=2 拿這份，
 * 畫面不寫死文字。預設的原則（2026-12-15）：**要動手的才響，只是讓你知道的不響**。
 *
 * - `scoped`：跟學生有關、整間教室都會發生的事——可選「關／我的課／全教室」。
 * - `personal`：本來就只發給這堂課的人（或被排課的人），只有開／關（開 = MINE）。
 * - `admin`：只給管理員，只有開／關（開 = ALL）；其他身分看不到這一類。
 */
type Kind = "scoped" | "personal" | "admin";

export type NotificationGroup = "上課" | "學生";

type Definition = {
  type: ActiveNotificationType;
  kind: Kind;
  group: NotificationGroup;
  label: string;
  /** 沒調過的人的範圍，也是設定頁標「建議」的那一個。 */
  recommended: NotificationScope;
  /** 什麼時候響。 */
  when: string;
  /** 誰會收到。 */
  who: string;
  /** 點開後到哪。 */
  opens: string;
  /** 關掉之後，同一件事在哪裡還看得到。 */
  fallback: string;
  /** 設定頁的範例，跟真的推播同樣的寫法。 */
  example: { title: string; body: string };
};

/** 待確認收款、出席沒有課卡合併成「下課結帳」（2026-12）；舊版 App 還會送舊的類別來。 */
type LegacyNotificationType = "UNPAID_CARD" | "UNBOUND_ATTENDANCE";
export type ActiveNotificationType = Exclude<NotificationType, LegacyNotificationType>;

export function activeType(type: NotificationType): ActiveNotificationType {
  return type === "UNPAID_CARD" || type === "UNBOUND_ATTENDANCE" ? "CHECKOUT" : type;
}

const CHOSEN_SCOPE = "你選的範圍";

/** 設定頁的順序。 */
export const NOTIFICATION_DEFINITIONS: Definition[] = [
  {
    type: "LESSON_START",
    kind: "personal",
    group: "上課",
    label: "上課前提醒",
    recommended: "MINE",
    when: "上課前 30 分鐘",
    who: "這堂課的老師和小幫手",
    opens: "點名頁",
    fallback: "「今天」頁的下一堂",
    example: { title: "快上課了：Bachata 初階", body: "19:30–21:00 · 台南 · 預計 12 人" },
  },
  {
    type: "USUAL_LESSON_UNOPENED",
    kind: "personal",
    group: "上課",
    label: "平常有課、今天還沒開",
    recommended: "MINE",
    when: "平常這時候有上的課，開課前 1 小時還沒排。有人開了課或按了「今天不上課」就不會響",
    who: "上次這堂課的老師和小幫手",
    opens: "「今天」頁，一鍵照上次開課",
    fallback: "「今天」頁的「今天還沒開」",
    example: { title: "14:00 的 Body movement 還沒開課", body: "平常週日這時候有課。點一下照上次開一堂，學生才能簽到。" },
  },
  {
    type: "ATTENDANCE_DUE",
    kind: "personal",
    group: "上課",
    label: "該點名了",
    recommended: "MINE",
    when: "下課 15 分鐘後還沒點名。點過名就不會響",
    who: "這堂課的老師和小幫手",
    opens: "點名頁",
    fallback: "「今天」頁的還沒點名",
    example: { title: "還沒點名：Bachata 初階", body: "19:30–21:00 已經下課，8 人自助簽到了" },
  },
  {
    type: "LESSON_ASSIGNED",
    kind: "personal",
    group: "上課",
    label: "排課通知",
    recommended: "MINE",
    when: "別人把你排進一堂課時。自己排自己不會響",
    who: "被排進去的人",
    opens: "課程頁",
    fallback: "課程列表",
    example: { title: "你被排進「Salsa 中階」當小幫手", body: "下一堂 12/17（四）20:00 · 台南" },
  },
  {
    type: "ATTENDANCE_OVERDUE",
    kind: "admin",
    group: "上課",
    label: "昨天還沒點名",
    recommended: "ALL",
    when: "早上 9 點，一天最多一則。都點完就不會響",
    who: "管理員",
    opens: "點名頁；超過一堂開「今天」頁",
    fallback: "「今天」頁的還沒點名",
    example: { title: "昨天有 2 堂還沒點名", body: "Bachata 初階 19:30、Salsa 中階 21:00" },
  },
  {
    type: "CHECKOUT",
    kind: "scoped",
    group: "學生",
    label: "下課結帳",
    recommended: "MINE",
    when: "下課時合併成一則，沒人要結帳就不響。不是上課時買的課卡，買的當下響",
    who: CHOSEN_SCOPE,
    opens: "點名結果頁",
    fallback: "待處理的「要處理」",
    example: {
      title: "Bachata 初階 下課了，5 人要結帳",
      body: "小安、小宇 單堂 NT$800，小美「8 堂卡」NT$2,400，阿哲、Mia 沒有課卡",
    },
  },
  {
    type: "NEEDS_RENEWAL",
    kind: "scoped",
    group: "學生",
    label: "已經沒卡",
    recommended: "OFF",
    when: "學生的最後一張課卡用完時。一人響一次",
    who: CHOSEN_SCOPE,
    opens: "學生頁",
    fallback: "待處理的「提醒」",
    example: { title: "已經沒卡", body: "小安 的「8 堂卡」用完了" },
  },
  {
    type: "NEW_STUDENT",
    kind: "scoped",
    group: "學生",
    label: "新同學",
    recommended: "OFF",
    when: "第一次來的學生自助簽到時。一人響一次",
    who: CHOSEN_SCOPE,
    opens: "學生頁",
    fallback: "點名頁的「新學員」",
    example: { title: "新同學", body: "小安 第一次來上課，自助簽到了「Bachata 初階」" },
  },
];

const BY_TYPE = new Map(NOTIFICATION_DEFINITIONS.map((d) => [d.type, d]));

export function definitionOf(type: NotificationType): Definition {
  return BY_TYPE.get(activeType(type))!;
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
  const { recommended } = definitionOf(type);
  return scopeOptions(type, role).includes(recommended) ? recommended : "OFF";
}

/** 打開開關時的範圍：建議的；建議是關的就用最小的那個。 */
export function switchedOnScope(type: NotificationType, role: string): NotificationScope {
  const recommended = defaultScope(type, role);
  if (recommended !== "OFF") return recommended;
  return scopeOptions(type, role).find((s) => s !== "OFF") ?? "OFF";
}

/** 範圍選項下面的一行字。 */
export function scopeHint(
  type: NotificationType,
  role: string,
  scope: NotificationScope
): string | null {
  if (scope === "ALL") return "這間教室的每一堂課";
  if (scope !== "MINE") return null;
  // 老師沒有帳號的課沒有人會響，改由管理員收（src/service/push.ts）。
  return activeType(type) === "CHECKOUT" && isAdminRole(role)
    ? "你教的、幫忙的課，和老師沒帳號的課"
    : "你教的、當小幫手的課";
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
