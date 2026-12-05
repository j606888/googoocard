import { format } from "date-fns";

/**
 * 時段分頁的「平常的時間」（2026-12 課程頁改版）：課名下講一次「每週四 19:30–20:30」，
 * 時段列就只寫日期；跟平常不一樣的那幾堂才標一個小標籤（「改週三 20:00」「20:00 開始」）。
 * 純推導，時間用裝置時區（跟頁面其他地方的 `format` 一樣）。
 */

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

export interface UsualSchedule {
  /** 0 = 週日。 */
  weekday: number;
  /** "19:30" */
  start: string;
  /** "20:30" */
  end: string;
}

type TimedPeriod = { startTime: string; endTime: string };

const slotOf = (period: TimedPeriod): UsualSchedule => {
  const start = new Date(period.startTime);
  return {
    weekday: start.getDay(),
    start: format(start, "HH:mm"),
    end: format(new Date(period.endTime), "HH:mm"),
  };
};

const keyOf = (slot: UsualSchedule) => `${slot.weekday} ${slot.start} ${slot.end}`;

/** 只看最近這幾堂（含還沒上的）決定「平常」：課改過時間，新的時間幾週後就是平常。 */
const RECENT_FOR_USUAL = 4;

/**
 * 最近 4 堂裡最常見的（星期, 開始, 結束）。同樣多的時候取最近排的那一種——課改時間之後，「平常」是新的。
 * 只有一堂的課那一堂就是平常；兩堂以上卻沒有任何一種出現兩次 = 不規則，回 null（就不標異動）。
 */
export const usualSchedule = (periods: TimedPeriod[]): UsualSchedule | null => {
  if (periods.length === 0) return null;
  const sorted = [...periods]
    .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())
    .slice(-RECENT_FOR_USUAL);
  const counts = new Map<string, { slot: UsualSchedule; count: number; lastIndex: number }>();
  sorted.forEach((period, index) => {
    const slot = slotOf(period);
    const key = keyOf(slot);
    const entry = counts.get(key);
    if (entry) {
      entry.count += 1;
      entry.lastIndex = index;
    } else {
      counts.set(key, { slot, count: 1, lastIndex: index });
    }
  });
  let best: { slot: UsualSchedule; count: number; lastIndex: number } | null = null;
  for (const entry of counts.values()) {
    if (!best || entry.count > best.count || (entry.count === best.count && entry.lastIndex > best.lastIndex)) {
      best = entry;
    }
  }
  if (!best || (sorted.length > 1 && best.count < 2)) return null;
  return best.slot;
};

/** 「每週四 19:30–20:30」。 */
export const usualScheduleLabel = (usual: UsualSchedule | null): string | null =>
  usual ? `每週${WEEKDAYS[usual.weekday]} ${usual.start}–${usual.end}` : null;

/**
 * 這一堂跟平常哪裡不一樣，講成一個短標籤；一樣（或沒有「平常」）回 null。
 * - 換了星期：「改週三 20:00」（時間沒變就只寫「改週三」）
 * - 同一天、開始時間不同：「20:00 開始」（結束也不同就寫「20:00–21:30」）
 * - 只有下課時間不同：「21:00 下課」
 */
export const scheduleDeviationLabel = (period: TimedPeriod, usual: UsualSchedule | null): string | null => {
  if (!usual) return null;
  const slot = slotOf(period);
  const startDiffers = slot.start !== usual.start;
  const endDiffers = slot.end !== usual.end;
  if (slot.weekday !== usual.weekday) {
    return startDiffers ? `改週${WEEKDAYS[slot.weekday]} ${slot.start}` : `改週${WEEKDAYS[slot.weekday]}`;
  }
  if (startDiffers && endDiffers) return `${slot.start}–${slot.end}`;
  if (startDiffers) return `${slot.start} 開始`;
  if (endDiffers) return `${slot.end} 下課`;
  return null;
};
