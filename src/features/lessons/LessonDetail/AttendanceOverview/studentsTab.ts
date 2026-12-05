import { format } from "date-fns";
import {
  LAPSED_DAYS,
  regularityOf,
  sortRosterRows,
  type AttentionItem,
  type CardStatus,
  type Regularity,
  type RosterRow,
  type RosterSort,
} from "@/domains/attendance/rosterInsights";

/**
 * 課程頁「學生」分頁的純推導（2026-12 改版）。用卡上課的人想來再來，沒有「缺席」——
 * 名單依來的頻率分組、圓點只分有來／沒來；只有報整期的人沒來才算數（曠課）。
 */

/** 每列畫最近幾堂的圓點。 */
export const PRESENCE_DOTS = 8;

/** `grouped` = 依「常來／偶爾來／一個月以上沒來」分組（預設）。 */
export type StudentsTabSort = "grouped" | RosterSort;

export const REGULARITY_LABEL: Record<Regularity, string> = {
  regular: "常來",
  occasional: "偶爾來",
  lapsed: "一個月以上沒來",
};

const REGULARITY_ORDER: Regularity[] = ["regular", "occasional", "lapsed"];

export type RosterGroup = {
  key: Regularity | "all";
  /** null = 沒分組（選了其他排序），不畫組標題。 */
  title: string | null;
  rows: RosterRow[];
};

const byName = (a: RosterRow, b: RosterRow) => a.student.name.localeCompare(b.student.name, "zh-Hant");

/** 組內：最近來過的在前，沒來過的最後，同時間依姓名。 */
const byLastAttended = (a: RosterRow, b: RosterRow) => {
  const at = (row: RosterRow) => (row.lastAttendedStartTime ? new Date(row.lastAttendedStartTime).getTime() : -Infinity);
  return at(b) - at(a) || byName(a, b);
};

export function groupRosterRows(rows: RosterRow[], sort: StudentsTabSort, now: Date = new Date()): RosterGroup[] {
  if (sort !== "grouped") return [{ key: "all", title: null, rows: sortRosterRows(rows, sort) }];

  const buckets = new Map<Regularity, RosterRow[]>(REGULARITY_ORDER.map((key) => [key, []]));
  for (const row of rows) buckets.get(regularityOf(row.student.attendances, now))!.push(row);

  return REGULARITY_ORDER.flatMap((key) => {
    const groupRows = buckets.get(key)!;
    if (groupRows.length === 0) return [];
    return [{ key, title: REGULARITY_LABEL[key], rows: [...groupRows].sort(byLastAttended) }];
  });
}

/** 沒卡時這門課為什麼不能扣——名單小字和「要處理」共用。整期學生不用卡，回 null。 */
export function noCardReason(status: CardStatus): string | null {
  if (status.term || status.level !== "none") return null;
  if (status.blockedCardCount > 0) return "複習卡還沒有這個舞種的資格";
  if (status.otherSessions > 0) return "手上的卡這門課不能用";
  return "卡用完了";
}

/** 名單第二行：「上次 12/3 · 卡用完了」。 */
export function rosterSubline(row: Pick<RosterRow, "student" | "lastAttendedStartTime">): string {
  const last = row.lastAttendedStartTime
    ? `上次 ${format(new Date(row.lastAttendedStartTime), "M/d")}`
    : "還沒來過";
  const reason = noCardReason(row.student.cardStatus);
  return reason ? `${last} · ${reason}` : last;
}

export type CardChip = { label: string; tone: "ok" | "low" | "none" | "term" };

/** 右邊的卡況：剩 N 堂（綠）、剩 1 堂（琥珀）、沒卡（灰）、整期。 */
export function cardChip(status: CardStatus): CardChip {
  if (status.term) return { label: "整期", tone: "term" };
  if (status.level === "none") return { label: status.blockedCardCount > 0 ? "資格不符" : "沒卡", tone: "none" };
  return { label: `剩 ${status.usableSessions} 堂`, tone: status.level === "low" ? "low" : "ok" };
}

export type TodoAction = "buy" | "open";

export type TodoItem = {
  item: AttentionItem;
  /** 名字後面那句話，白話：「卡用完了，上次 12/3 有來」。 */
  text: string;
  action: TodoAction;
};

/**
 * 「要處理」：只留老師現在能做一件事解決的——沒卡／快用完而且最近還有來（買卡）、
 * 資格不符（看學生）、整期連續沒來（看學生）。用卡的人很久沒來不放這裡：名單分組就看得到，
 * 也沒有什麼好「處理」的。一個月以上沒來的人卡沒了也不放——沒有要扣的課。
 */
export function todoItems(items: AttentionItem[], now: Date = new Date()): TodoItem[] {
  const recentlyHere = (item: AttentionItem) =>
    item.lastAttendedStartTime !== null &&
    now.getTime() - new Date(item.lastAttendedStartTime).getTime() <= LAPSED_DAYS * 86_400_000;
  const lastLabel = (item: AttentionItem) =>
    item.lastAttendedStartTime ? `上次 ${format(new Date(item.lastAttendedStartTime), "M/d")} 有來` : "";

  const todos: TodoItem[] = [];
  for (const item of items) {
    if (item.kind === "no_card") {
      if (!recentlyHere(item)) continue;
      if (item.blockedOnly) {
        todos.push({ item, text: "複習卡還沒有這個舞種的資格", action: "open" });
      } else {
        const reason = noCardReason(item.student.cardStatus) ?? "卡用完了";
        todos.push({ item, text: `${reason}，${lastLabel(item)}`, action: "buy" });
      }
    } else if (item.kind === "low_sessions") {
      if (!recentlyHere(item)) continue;
      todos.push({ item, text: `卡只剩 ${item.usableSessions} 堂，最近還有來`, action: "buy" });
    } else if (item.student.cardStatus.term) {
      todos.push({ item, text: `報了整期，連續 ${item.absenceRun} 堂沒來`, action: "open" });
    }
  }
  return todos;
}
