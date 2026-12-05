import { format } from "date-fns";
import type { Regularity } from "@/domains/attendance/rosterInsights";
import type { CardOption, CardPreview } from "@/service/attendancePreview";

/**
 * 點名名單的分組與換卡——純函式，`useAttendanceFlow` 與點名列共用，測試在 `attendanceRows.test.ts`。
 * 2026-12 點名頁改版：「預計會來」→「最近常來」→ 收起來的「很久沒來 · 教室其他學生」。
 */

export type AttendanceGroups<T> = {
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
}: {
  students: T[];
  rosterIds: Iterable<number>;
  expectedIds: Iterable<number>;
  enrolledIds: Iterable<number>;
  regularity: Map<number, Regularity>;
}): AttendanceGroups<T> => {
  const roster = new Set(rosterIds);
  const expected = new Set(expectedIds);
  const enrolled = new Set(enrolledIds);
  const groups: AttendanceGroups<T> = { booked: [], recent: [], lapsed: [], others: [] };
  for (const student of students) {
    if (enrolled.has(student.id)) continue;
    if (expected.has(student.id)) groups.booked.push(student);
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

/** 目前會扣的那張：老師選的（還在選項裡的話）→ 引擎自動挑的 → 沒有（choose 還沒選）。 */
export const currentCardId = (
  preview: CardPreview | undefined,
  choice: number | undefined
): number | null => {
  const options = cardOptionsOf(preview);
  if (choice !== undefined && options.some((o) => o.studentCardId === choice)) return choice;
  return preview?.kind === "auto" ? preview.studentCardId : null;
};

/**
 * 有得選的列的第二行：「Hustle 8 堂 · 點這裡換卡」；choose 還沒選是「3 張卡 · 選一張」。
 * 沒得選回 null，呼叫端照用 `rowCardLine()`。
 */
export const pickableCardLine = (
  preview: CardPreview | undefined,
  choice: number | undefined
): string | null => {
  const options = cardOptionsOf(preview);
  if (options.length === 0) return null;
  const id = currentCardId(preview, choice);
  const card = options.find((o) => o.studentCardId === id);
  return card ? `${card.cardName} · 點這裡換卡` : `${options.length} 張卡 · 選一張`;
};

/** 換卡選項右邊那一小段：「剩 7 堂 · 3/1 到期」。 */
export const cardOptionMeta = (option: CardOption): string =>
  option.expiredAt
    ? `剩 ${option.remaining} 堂 · ${format(new Date(option.expiredAt), "M/d")} 到期`
    : `剩 ${option.remaining} 堂`;

/**
 * 送出點名時的 `cardChoices`：只送有勾、有得選、而且老師真的選了（還在選項裡）的人。
 * 沒有任何一筆回 undefined（請求裡就不帶這個欄位）。
 */
export const cardChoicesPayload = (
  selectedIds: number[],
  previews: Record<number, CardPreview> | undefined,
  choices: Map<number, number>
): Record<string, number> | undefined => {
  const payload: Record<string, number> = {};
  for (const studentId of selectedIds) {
    const choice = choices.get(studentId);
    if (choice === undefined) continue;
    if (!cardOptionsOf(previews?.[studentId]).some((o) => o.studentCardId === choice)) continue;
    payload[String(studentId)] = choice;
  }
  return Object.keys(payload).length > 0 ? payload : undefined;
};

/** 底部那一句：「已勾 5 人」「已勾 5 人，Winnie 要收錢」「已勾 5 人，2 人要收錢」。 */
export const checkedSummary = (count: number, needPayNames: string[]): string => {
  const base = `已勾 ${count} 人`;
  if (needPayNames.length === 0) return base;
  return needPayNames.length === 1
    ? `${base}，${needPayNames[0]} 要收錢`
    : `${base}，${needPayNames.length} 人要收錢`;
};
