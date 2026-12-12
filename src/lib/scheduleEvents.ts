import { addDaysToDateKey } from "@/lib/taipei-date";

/**
 * 課表事件（`ScheduleEvent`）：只是讓學生知道有這件事——不點名、不扣卡。
 * Pure, shared by server and client (LIFF 月曆、老師行事曆、LINE「課表」、之後的 MCP).
 */

export const SCHEDULE_EVENT_KINDS = ["trial", "practice", "party", "closed", "event", "notice"] as const;
export type ScheduleEventKind = (typeof SCHEDULE_EVENT_KINDS)[number];

export const isScheduleEventKind = (value: unknown): value is ScheduleEventKind =>
  typeof value === "string" && (SCHEDULE_EVENT_KINDS as readonly string[]).includes(value);

export const SCHEDULE_EVENT_LABELS: Record<ScheduleEventKind, string> = {
  trial: "體驗課",
  practice: "練習",
  party: "Party",
  closed: "停課",
  event: "活動",
  notice: "公告",
};

/** Longest event, in days — a typo guard (a whole-month 停課 is still fine). */
export const MAX_EVENT_DAYS = 62;

/** What every API returns for an event. Dates are Taipei `"YYYY-MM-DD"`, times `"HH:mm"`. */
export type ScheduleEventPayload = {
  id: number;
  kind: ScheduleEventKind;
  title: string | null;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  danceStyleId: number | null;
  locationId: number | null;
  note: string | null;
  url: string | null;
};

/** 「練習」 when untitled; a 停課 with a style reads「Zouk 停課」. */
export function eventTitle(
  event: Pick<ScheduleEventPayload, "kind" | "title">,
  styleName?: string | null
): string {
  if (event.title) return event.title;
  const label = SCHEDULE_EVENT_LABELS[event.kind];
  return event.kind === "closed" && styleName ? `${styleName} ${label}` : label;
}

/** 「19:30–20:30」「19:30」 or null (all day). */
export function eventTimeLabel(event: Pick<ScheduleEventPayload, "startTime" | "endTime">): string | null {
  if (!event.startTime) return null;
  return event.endTime ? `${event.startTime}–${event.endTime}` : event.startTime;
}

/** Every Taipei date key the event covers, start to end inclusive. */
export function eventDateKeys(event: Pick<ScheduleEventPayload, "startDate" | "endDate">): string[] {
  const keys: string[] = [];
  for (let key = event.startDate; key <= event.endDate && keys.length <= MAX_EVENT_DAYS; key = addDaysToDateKey(key, 1)) {
    keys.push(key);
  }
  return keys;
}

/**
 * Does the event show under a style／location filter? An event without a style
 * (or location) is for everyone, so it shows under every filter.
 */
export function eventMatchesFilter(
  event: Pick<ScheduleEventPayload, "danceStyleId" | "locationId">,
  filter: { danceStyleId?: number | null; locationId?: number | null }
): boolean {
  if (filter.danceStyleId != null && event.danceStyleId !== null && event.danceStyleId !== filter.danceStyleId) {
    return false;
  }
  if (filter.locationId != null && event.locationId !== null && event.locationId !== filter.locationId) {
    return false;
  }
  return true;
}

/**
 * Does a 停課 cover this lesson period (same day, and its style／location if it
 * names one)? Used to warn the teacher about periods still on the calendar.
 */
export function closedCoversPeriod(
  event: Pick<ScheduleEventPayload, "kind" | "startDate" | "endDate" | "danceStyleId" | "locationId">,
  period: { dateKey: string; danceStyleId: number; locationId: number | null }
): boolean {
  return (
    event.kind === "closed" &&
    period.dateKey >= event.startDate &&
    period.dateKey <= event.endDate &&
    (event.danceStyleId === null || event.danceStyleId === period.danceStyleId) &&
    (event.locationId === null || event.locationId === period.locationId)
  );
}

/** Sort key within a day: all-day first (停課 on top), then by start time. */
export const eventSortKey = (event: Pick<ScheduleEventPayload, "kind" | "startTime">) =>
  `${event.startTime ?? (event.kind === "closed" ? "00:00" : "00:01")}`;
