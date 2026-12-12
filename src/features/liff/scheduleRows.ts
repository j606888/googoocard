import {
  eventDateKeys,
  eventMatchesFilter,
  eventSortKey,
  eventTimeLabel,
  eventTitle,
  type ScheduleEventKind,
  type ScheduleEventPayload,
} from "@/lib/scheduleEvents";
import { dateKeyOf, shortDay, taipeiTime } from "./scheduleDates";

/**
 * LIFF「課表」把課和課表事件混成同一種列（時間＋標題），清單和月曆共用。
 * Pure — everything in Taipei time.
 */

export type SchedulePeriod = {
  id: number;
  lessonId: number;
  startTime: string;
  endTime: string;
  lessonName: string;
  danceStyleId: number;
  levelLabel: string | null;
  teacherNames: string[];
  location: { id: number; name: string } | null;
};

export type ScheduleFilter = { styleId: number | null; locationId: number | null; mine: boolean };

export type ScheduleRow = {
  key: string;
  kind: "lesson" | ScheduleEventKind;
  sortKey: string;
  time: string;
  title: string;
  styleId: number | null;
  mine: boolean;
  period: SchedulePeriod | null;
  event: ScheduleEventPayload | null;
};

export type ScheduleDay = {
  key: string;
  /** Last day, when the whole entry is one multi-day event (1/23–24). */
  endKey: string | null;
  past: boolean;
  rows: ScheduleRow[];
};

type Source = {
  periods: SchedulePeriod[];
  events: ScheduleEventPayload[];
  myLessonIds: number[];
  styleNames: Map<number, string>;
};

const isMultiDay = (e: ScheduleEventPayload) => e.startDate !== e.endDate;

/** Periods and events after the filters. 事件不分「我的」，照樣列。 */
function applyFilter({ periods, events, myLessonIds }: Source, filter: ScheduleFilter) {
  const my = new Set(myLessonIds);
  return {
    my,
    periods: periods.filter(
      (p) =>
        (filter.styleId === null || p.danceStyleId === filter.styleId) &&
        (filter.locationId === null || p.location?.id === filter.locationId) &&
        (!filter.mine || my.has(p.lessonId))
    ),
    events: events.filter((e) => eventMatchesFilter(e, { danceStyleId: filter.styleId, locationId: filter.locationId })),
  };
}

const lessonRow = (p: SchedulePeriod, mine: boolean): ScheduleRow => ({
  key: `period-${p.id}`,
  kind: "lesson",
  sortKey: taipeiTime(p.startTime),
  time: `${taipeiTime(p.startTime)}–${taipeiTime(p.endTime)}`,
  title: p.lessonName,
  styleId: p.danceStyleId,
  mine,
  period: p,
  event: null,
});

function eventRow(e: ScheduleEventPayload, styleNames: Map<number, string>): ScheduleRow {
  const styleName = e.danceStyleId ? styleNames.get(e.danceStyleId) ?? null : null;
  return {
    key: `event-${e.id}`,
    kind: e.kind,
    sortKey: eventSortKey(e),
    time: eventTimeLabel(e) ?? (isMultiDay(e) ? `到 ${shortDay(e.endDate)}` : "全天"),
    // 「Zouk 體驗課」: which style is what a newcomer needs to know.
    title: e.kind === "trial" && !e.title && styleName ? `${styleName} ${eventTitle(e)}` : eventTitle(e, styleName),
    styleId: e.danceStyleId,
    mine: false,
    period: null,
    event: e,
  };
}

/** 照時間排；全天的在最上面（停課最先）。 */
const sortRows = (rows: ScheduleRow[]) => rows.sort((a, b) => a.sortKey.localeCompare(b.sortKey));

/** 月曆用：日期 → 那天的列；跨天的事件每一天都有。 */
export function rowsByDay(source: Source, filter: ScheduleFilter): Map<string, ScheduleRow[]> {
  const { my, periods, events } = applyFilter(source, filter);
  const map = new Map<string, ScheduleRow[]>();
  const add = (key: string, row: ScheduleRow) => map.set(key, [...(map.get(key) ?? []), row]);
  for (const p of periods) add(dateKeyOf(p.startTime), lessonRow(p, my.has(p.lessonId)));
  for (const e of events) for (const key of eventDateKeys(e)) add(key, eventRow(e, source.styleNames));
  for (const rows of map.values()) sortRows(rows);
  return map;
}

/**
 * 清單用：有東西的日子，依日期排。跨天的事件只列一次——在開始那天；已經開始、還沒結束的
 * 列在今天；上個月就開始的列在 `rangeStart`。
 */
export function scheduleDays(source: Source, filter: ScheduleFilter, todayKey: string, rangeStart: string): ScheduleDay[] {
  const { my, periods, events } = applyFilter(source, filter);
  const map = new Map<string, ScheduleRow[]>();
  const add = (key: string, row: ScheduleRow) => map.set(key, [...(map.get(key) ?? []), row]);
  for (const p of periods) add(dateKeyOf(p.startTime), lessonRow(p, my.has(p.lessonId)));
  for (const e of events) {
    const ongoing = e.startDate < todayKey && e.endDate >= todayKey;
    const anchor = ongoing ? todayKey : e.startDate;
    add(anchor < rangeStart ? rangeStart : anchor, eventRow(e, source.styleNames));
  }
  return [...map]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, rows]) => {
      sortRows(rows);
      const end = rows[0].event?.endDate ?? key;
      const sameSpan = end > key && rows.every((r) => r.event?.endDate === end);
      return { key, endKey: sameSpan ? end : null, past: key < todayKey, rows };
    });
}

const TAG_WORDS: Record<ScheduleEventKind, string> = {
  trial: "體驗",
  practice: "練習",
  party: "Party",
  closed: "停課",
  event: "活動",
  notice: "公告",
};

export type CellTag = { key: string; kind: ScheduleRow["kind"]; styleId: number | null; word: string | null };

/**
 * 月曆格子裡的字：有課寫舞種名（`word: null`，由畫面填）、其他寫類型。
 * 有課的日子不寫「練習」——課後練習是常態，寫了只是多一個字。
 */
export function cellTags(rows: ScheduleRow[]): CellTag[] {
  const hasLesson = rows.some((r) => r.kind === "lesson");
  const tags = new Map<string, CellTag>();
  for (const r of rows) {
    if (r.kind === "practice" && hasLesson) continue;
    const key = `${r.kind}-${r.styleId}`;
    if (!tags.has(key)) tags.set(key, { key, kind: r.kind, styleId: r.styleId, word: r.kind === "lesson" ? null : TAG_WORDS[r.kind] });
  }
  return [...tags.values()];
}
