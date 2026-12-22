import { format } from "date-fns";
import { formatCardSerial } from "@/lib/cardSerial";
import { formatMoney } from "@/lib/money";
import type { Regularity } from "@/domains/attendance/rosterInsights";
import type { CardOption, CardPreview } from "@/service/attendancePreview";

/**
 * 點名名單的分組與換卡——純函式，`useAttendanceFlow` 與點名列共用，測試在 `attendanceRows.test.ts`。
 * 點名頁分組：「學生自己簽到的」→「預計會來」→「常來的」→ 收起來的「很久沒來 · 教室其他學生」。
 */

export type AttendanceGroups<T> = {
  /** 學生自己用 LINE 簽到的（進頁時已經勾好）：排最上面，老師只要掃一眼。 */
  selfChecked: T[];
  /** 預計會來（老師登記的預約、體驗名單）：不管在不在名冊。 */
  booked: T[];
  /** 名冊上最近常來或偶爾來的人。 */
  recent: T[];
  /** 名冊上很久沒來的人（收在最下面那一列裡）。 */
  lapsed: T[];
  /** 教室其他學生（不在這門課名冊上）。 */
  others: T[];
};

/**
 * 分組，各組維持傳進來的順序。整期的人不在這裡（另有整期區）。
 * 名冊上卻沒有出席資料的人（名冊查詢還沒回來、或資料對不上）當成「最近常來」——寧可多列、不要藏起來。
 */
export const groupAttendanceRows = <T extends { id: number }>({
  students,
  rosterIds,
  expectedIds,
  enrolledIds,
  regularity,
  selfCheckedIds = [],
}: {
  students: T[];
  rosterIds: Iterable<number>;
  /** 自助簽到的人：不管原本在哪一組，都排到最上面那一區。 */
  selfCheckedIds?: Iterable<number>;
  expectedIds: Iterable<number>;
  enrolledIds: Iterable<number>;
  regularity: Map<number, Regularity>;
}): AttendanceGroups<T> => {
  const roster = new Set(rosterIds);
  const expected = new Set(expectedIds);
  const enrolled = new Set(enrolledIds);
  const selfChecked = new Set(selfCheckedIds);
  const groups: AttendanceGroups<T> = { selfChecked: [], booked: [], recent: [], lapsed: [], others: [] };
  for (const student of students) {
    if (enrolled.has(student.id)) continue;
    if (selfChecked.has(student.id)) groups.selfChecked.push(student);
    else if (expected.has(student.id)) groups.booked.push(student);
    else if (!roster.has(student.id)) groups.others.push(student);
    else if (regularity.get(student.id) === "lapsed") groups.lapsed.push(student);
    else groups.recent.push(student);
  }
  return groups;
};

/** 「很久沒來 4 人 · 教室其他學生 51 人」——是 0 的那半句不寫。 */
export const moreRowLabel = (lapsed: number, others: number): string =>
  [lapsed > 0 && `很久沒來 ${lapsed} 人`, others > 0 && `教室其他學生 ${others} 人`]
    .filter(Boolean)
    .join(" · ");

/** 這列有沒有「這堂用哪張卡？」可以選（auto 有別張能換、或 choose）。 */
export const cardOptionsOf = (preview: CardPreview | undefined): CardOption[] =>
  preview && (preview.kind === "auto" || preview.kind === "choose") ? preview.options : [];

/**
 * 目前會扣的那張：老師選的（還在選項裡的話）→ 引擎自動挑的 → 有好幾張、引擎不替老師決定時
 * 預設第一張（選項已照引擎的推薦排好：剩最少的先用完）。老師不同意再換。
 */
export const currentCardId = (
  preview: CardPreview | undefined,
  choice: number | undefined
): number | null => {
  const options = cardOptionsOf(preview);
  if (choice !== undefined && options.some((o) => o.studentCardId === choice)) return choice;
  if (preview?.kind === "auto") return preview.studentCardId;
  return options[0]?.studentCardId ?? null;
};

/** 目前會扣的那張的選項資料；沒得選（只有一張）回 null。 */
export const currentCardOption = (
  preview: CardPreview | undefined,
  choice: number | undefined
): CardOption | null => {
  const id = currentCardId(preview, choice);
  return cardOptionsOf(preview).find((o) => o.studentCardId === id) ?? null;
};

/**
 * 有得選的列的第二行：「用 #A0414 · 剩 4 → 3」（後面接「換一張」）。幾張卡同名時只靠卡號分；
 * 不同名（複習卡＋一般卡）才把卡名寫出來。沒得選回 null，呼叫端照用 `rowCardLine()`。
 */
export const pickableCardLine = (
  preview: CardPreview | undefined,
  choice: number | undefined
): string | null => {
  const options = cardOptionsOf(preview);
  const card = currentCardOption(preview, choice);
  if (!card) return null;
  const sameName = options.every((o) => o.cardName === card.cardName);
  const sessions =
    card.totalSessions === 1 && card.remainingAfter <= 0
      ? "這堂用完"
      : `剩 ${card.remaining} → ${Math.max(card.remainingAfter, 0)}`;
  return `${sameName ? "用 " : `${card.cardName} `}${formatCardSerial(card.serialNumber)} · ${sessions}`;
};

/** 換卡選項第一行：「進階6堂 #A0414」。 */
export const cardOptionTitle = (option: CardOption): string =>
  `${option.cardName} ${formatCardSerial(option.serialNumber)}`;

/** 換卡選項第二行：「12/3 買 · 剩 7 堂 · 3/1 到期 · 未付 $2,400」。 */
export const cardOptionMeta = (option: CardOption): string =>
  [
    `${format(new Date(option.purchasedAt), "M/d")} 買`,
    `剩 ${option.remaining} 堂`,
    option.expiredAt && `${format(new Date(option.expiredAt), "M/d")} 到期`,
    option.unpaidAmount > 0 && `未付 $${formatMoney(option.unpaidAmount)}`,
  ]
    .filter(Boolean)
    .join(" · ");

/**
 * 送出點名時的 `cardChoices`：有勾、有得選的人裡，老師選了的（還在選項裡）＋引擎不替老師決定的
 * （choose）預設那張。引擎自己會挑、老師也沒換的不送。沒有任何一筆回 undefined。
 */
export const cardChoicesPayload = (
  selectedIds: number[],
  previews: Record<number, CardPreview> | undefined,
  choices: Map<number, number>
): Record<string, number> | undefined => {
  const payload: Record<string, number> = {};
  for (const studentId of selectedIds) {
    const preview = previews?.[studentId];
    const options = cardOptionsOf(preview);
    const choice = choices.get(studentId);
    const chosen = choice !== undefined && options.some((o) => o.studentCardId === choice);
    if (chosen) payload[String(studentId)] = choice;
    else if (preview?.kind === "choose" && options.length > 0) payload[String(studentId)] = options[0].studentCardId;
  }
  return Object.keys(payload).length > 0 ? payload : undefined;
};

/** 勾了卻沒卡的人「怎麼付？」：單堂（送出點名後記一筆未付單堂）或先記著（進結帳頁再處理）。 */
export type PayChoice = { kind: "dropIn"; amount: number; optionName: string | null } | { kind: "later" };

/**
 * 底部「下課要收 $X」：勾了的人裡，這堂會扣的卡還沒付的錢＋選了單堂的錢。
 * 只算這堂課會用到的那張卡——他別堂課欠的不是這堂下課要收的。
 */
export const dueAtCheckout = (
  selectedIds: number[],
  previews: Record<number, CardPreview> | undefined,
  choices: Map<number, number>,
  payChoices: Map<number, PayChoice>
): number => {
  let due = 0;
  for (const studentId of selectedIds) {
    const preview = previews?.[studentId];
    if (preview?.kind === "covered") due += preview.unpaidAmount;
    else if (preview?.kind === "auto" || preview?.kind === "choose") {
      const option = currentCardOption(preview, choices.get(studentId));
      due += option ? option.unpaidAmount : preview.kind === "auto" ? preview.unpaidAmount : 0;
    } else {
      const pay = payChoices.get(studentId);
      if (pay?.kind === "dropIn") due += pay.amount;
    }
  }
  return due;
};
