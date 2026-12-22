import type { Student } from "@/store/slices/students";
import type { Lesson, Period } from "@/store/slices/lessons";
import { cardStatusFor, type CardStatus } from "@/domains/attendance/rosterInsights";
import { formatMoney } from "@/lib/money";
import type { CardPreview } from "@/service/attendancePreview";

/**
 * 點名流程的純推導。全部是純函式，和 React 無關——
 * 手機整頁流程與（Wave 3 之後的）桌面面板共用同一份規則，
 * 抽出來是為了兩個外殼不會各自長出一份略有出入的過濾邏輯。
 *
 * 有狀態的部分在 `useAttendanceFlow.ts`。
 */

/** 這堂課已經有名冊的學生 id。用來在名單上標「已在課程中」。 */
export const lessonStudentIds = (lesson?: Pick<Lesson, "students">): number[] =>
  lesson?.students.map((student) => student.id) ?? [];

/** 從 lesson 取出這次要點名的時段；找不到回 undefined（呼叫端顯示載入中）。 */
export const findPeriod = (
  lesson: Pick<Lesson, "periods"> | undefined,
  periodId: number
): Period | undefined =>
  lesson?.periods.find((period) => period.id === periodId);

/**
 * 依 id 取出被勾選的學生，**維持 students 的原始順序**
 * （而不是勾選順序）——已選清單才不會在勾選時跳動。
 */
export const selectStudents = (
  students: Student[] | undefined,
  selectedIds: number[]
): Student[] => {
  const ids = new Set(selectedIds);
  return students?.filter((student) => ids.has(student.id)) ?? [];
};

/** 姓名關鍵字過濾，大小寫不敏感；空字串或全空白代表不過濾。 */
export const filterByKeyword = (
  students: Student[] | undefined,
  keyword: string
): Student[] => {
  const needle = keyword.trim().toLowerCase();
  if (!needle) return students ?? [];
  return (
    students?.filter((student) =>
      student.name.toLowerCase().includes(needle)
    ) ?? []
  );
};

/** 名單拆成「這門課的學生」與「其他學生」，各自維持原本順序。 */
export const splitByRoster = <T extends { id: number }>(
  students: T[],
  rosterIds: number[]
): { roster: T[]; others: T[] } => {
  const ids = new Set(rosterIds);
  return {
    roster: students.filter((student) => ids.has(student.id)),
    others: students.filter((student) => !ids.has(student.id)),
  };
};

/**
 * 學生在**這堂課**還能扣多少——跟課程頁名冊（`/api/lessons/[id]/students`）
 * 同一條規則：只算這堂課掛的卡、還有堂數、沒停用的（名單 API 的
 * `studentCards` 已經只帶未停用、有堂數的卡），再交給 `cardStatusFor` 判斷資格。
 * 名冊外的學生也能算，不必多打一支 API。
 */
export const lessonCardStatus = (
  student: Pick<Student, "studentCards" | "danceLevels">,
  lesson: Pick<Lesson, "cards" | "danceStyleId" | "level" | "danceStyle">
): CardStatus => {
  const lessonCardIds = new Set(lesson.cards.map((card) => card.id));
  const cards = (student.studentCards ?? []).filter(
    (studentCard) =>
      lessonCardIds.has(studentCard.cardId) && studentCard.remainingSessions > 0
  );
  return cardStatusFor(cards, student.danceLevels ?? {}, lesson);
};

export type RowTag = { tone: "warning" | "danger"; label: string };

/**
 * 點名列尾端的狀態標籤：最多一個，只在有問題時出現。
 * 優先序：沒卡／資格不符 → 未付 $X → 最後 1 堂。卡況正常的學生什麼都不顯示。
 *
 * `cardCovered`：這個時段已經有紀錄、而且扣到卡了（例如自助簽到時扣的）——
 * 今天這堂已經付掉，剩幾堂不是這一刻的問題，不標沒卡／剩 1 堂。
 */
export const attendanceRowTag = ({
  cardStatus,
  unpaidAmount = 0,
  cardCovered = false,
}: {
  cardStatus?: CardStatus;
  unpaidAmount?: number;
  cardCovered?: boolean;
}): RowTag | null => {
  if (cardStatus && !cardCovered && cardStatus.level === "none") {
    return {
      tone: "warning",
      label:
        cardStatus.blockedCardCount > 0 && cardStatus.usableCardCount === 0
          ? "資格不符"
          : "沒卡",
    };
  }
  if (unpaidAmount > 0) {
    return { tone: "danger", label: `未付 $${formatMoney(unpaidAmount)}` };
  }
  if (cardStatus && !cardCovered && cardStatus.level === "low") {
    return { tone: "warning", label: "最後 1 堂" };
  }
  return null;
};

/**
 * 卡快用完的那一句（2026-12 使用者決定：剩幾堂平常不重要，只有「扣完剩 1 堂」或
 * 「這次用完就沒了」才講）。`remainingAfter` = 扣完這堂之後剩幾堂。點名列、單堂紀錄共用。
 */
export const cardRunningOutNote = (remainingAfter: number | null | undefined): string | null => {
  if (remainingAfter === null || remainingAfter === undefined) return null;
  if (remainingAfter <= 0) return "這次用完就沒了";
  if (remainingAfter === 1) return "扣完剩 1 堂";
  return null;
};

/**
 * 「進階6堂 · 剩 3 → 2」：扣這堂之前 → 之後。只有一堂的卡（單堂卡、體驗卡）沒有「剩幾堂」可講，
 * 寫「這堂用完」。2026-12-20 設計稿定案（取代「快用完才講」）：老師點名當下就看得到扣完剩多少。
 */
export const sessionsLine = (
  cardName: string,
  before: number,
  after: number,
  totalSessions: number | null
): string =>
  totalSessions === 1 && after <= 0
    ? `${cardName} · 這堂用完`
    : `${cardName} · 剩 ${before} → ${Math.max(after, 0)}`;

/**
 * 點名列第二行：完成點名時會扣哪張卡、扣完剩幾堂（`sessionsLine`）。
 * 答案來自伺服器的預覽（`GET …/card-preview`，跟引擎同一支選卡），這裡只負責講成一句話。
 * 沒卡的不講——列尾的「沒卡／資格不符」標籤已經說了。
 */
export const rowCardLine = (preview: CardPreview | undefined): string | null => {
  if (!preview) return null;
  switch (preview.kind) {
    case "auto":
      return sessionsLine(preview.cardName, preview.remaining, preview.remainingAfter, preview.totalSessions);
    case "covered":
      if (preview.cardName === null) return preview.unpaidAmount > 0 ? "單堂 · 下課付" : "已付單堂";
      return preview.remaining === null || preview.remainingBefore === null
        ? `${preview.cardName} · 已扣`
        : sessionsLine(preview.cardName, preview.remainingBefore, preview.remaining, preview.totalSessions);
    case "choose":
      return `${preview.count} 張卡 · 選一張`;
    case "enrolled":
      return `整期 · 第 ${preview.index} / ${preview.sessions} 堂，不扣卡`;
    default:
      return null;
  }
};

/**
 * 頁首的「5 / 8 人到了」。分母是名冊加上勾了的名冊外學生——
 * 只拿名冊當分母，臨時來的人一勾就會變成 9 / 8。
 */
export const attendanceProgress = (
  selectedIds: number[],
  rosterIds: number[]
): { arrived: number; expected: number } => ({
  arrived: selectedIds.length,
  expected: new Set([...rosterIds, ...selectedIds]).size,
});
