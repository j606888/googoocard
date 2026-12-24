import type { LocationSummary } from "@/lib/locations";
import type { DanceStyleSummary } from "@/lib/danceStyles";

/** Wire shapes of the LIFF check-in page (src/service/checkin.ts, /api/liff/checkin). */

export interface TodayPeriod {
  periodId: number;
  startTime: string;
  endTime: string;
  alreadyChecked: boolean;
  /** 報了整期、這堂在他報的堂數內：第幾堂（1 起算）。有它就不用付。 */
  termIndex?: number;
  /** 老師幫他登記了「預計會來」這一堂。只是提示，付費照舊。 */
  booked?: boolean;
}

export type TermAttendanceStatus = "present" | "leave" | "absent" | "upcoming" | "outside";

export interface UsableCardOption {
  studentCardId: number;
  name: string;
  serialNumber: number;
  remainingSessions: number;
  isPracticeCard: boolean;
}

export interface BuyableCardOption {
  cardId: number;
  name: string;
  sessions: number;
  price: number;
  isPracticeCard: boolean;
}

export interface LessonCardStatus {
  /** 每次出席扣幾堂（外師課 = 2）；剩不夠的卡不在 usable 裡。 */
  sessionsPerAttendance: number;
  /** 單堂價（不扣卡、下課付）；null = 這堂不開放單堂。 */
  dropInPrice: number | null;
  /** 單堂方案；[] = 不收單堂，只有一個且 name 是 "" = 單一價。 */
  dropInOptions: { name: string; price: number; note?: string }[];
  usable: UsableCardOption[];
  autoPickId: number | null;
  buyable: BuyableCardOption[];
}

export interface TodayLesson {
  lessonId: number;
  lessonName: string;
  danceStyle: DanceStyleSummary | null;
  /** 分部 — null when the lesson has none. */
  location: LocationSummary | null;
  periods: TodayPeriod[];
  cardStatus?: LessonCardStatus;
  /** 自己報了這門課的整期：共幾堂、每堂的出缺勤。 */
  term?: { sessions: number; statuses: TermAttendanceStatus[] } | null;
}

export interface UpcomingPeriod {
  periodId: number;
  lessonId: number;
  lessonName: string;
  danceStyle: DanceStyleSummary;
  location: LocationSummary | null;
  startTime: string;
  endTime: string;
}

export interface NextLesson extends UpcomingPeriod {
  /** A lesson the student has been in — 「你的下一堂」. */
  mine: boolean;
  cardStatus?: LessonCardStatus;
}

export interface MyCardSummary {
  id: number;
  name: string;
  serialNumber: number;
  remainingSessions: number;
  totalSessions: number;
  /** null = paid. */
  unpaidAmount: number | null;
  validUntil: string | null;
  lastUsedAt: string | null;
}

export interface MyTermSummary {
  lessonId: number;
  lessonName: string;
  danceStyle: DanceStyleSummary;
  sessions: number;
  statuses: TermAttendanceStatus[];
}

export interface TodayResponse {
  date: string;
  today: TodayLesson[];
  /** nextLesson / upcoming / monthAttendance only when there's no class today (src/service/checkin.ts). */
  nextLesson: NextLesson | null;
  upcoming: UpcomingPeriod[];
  /** With a student, every day: 「我的課」. */
  myTerms?: MyTermSummary[];
  myCards?: MyCardSummary[];
  monthAttendance?: number;
}

export interface CheckinResult {
  periodId: number;
  status: "checked" | "already_checked" | "no_card" | "drop_in" | "enrolled";
  /** status = enrolled：整期的第幾堂／共幾堂 */
  termIndex?: number;
  termSessions?: number;
  /** status = drop_in：這個時段的單堂費（下課付） */
  dropInAmount?: number;
  dropInOptionName?: string | null;
  cardName?: string;
  remainingSessions?: number;
  exhausted?: boolean;
}

export interface CheckinResponse {
  results: CheckinResult[];
  purchased: { id: number; serialNumber: number; name: string; finalPrice: number; isPaid: boolean } | null;
  /** Unpaid total of the card bought in this check-in (0 if none / free). */
  amountDue: number;
  /** Every card this student still owes for, oldest first. */
  unpaidCards: { id: number; serialNumber: number; name: string; finalPrice: number }[];
}

export const timeFmt = new Intl.DateTimeFormat("zh-TW", {
  timeZone: "Asia/Taipei",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export const dateFmt = new Intl.DateTimeFormat("zh-TW", {
  timeZone: "Asia/Taipei",
  month: "long",
  day: "numeric",
  weekday: "short",
});

/** Group the selected periods by lesson — the check-in APIs take one lesson at a time. */
export function groupSelectedByLesson(
  lessons: TodayLesson[],
  selected: Set<number>
): Map<number, number[]> {
  const byLesson = new Map<number, number[]>();
  lessons.forEach((lesson) => {
    const ids = lesson.periods
      .filter((p) => selected.has(p.periodId))
      .map((p) => p.periodId);
    if (ids.length) byLesson.set(lesson.lessonId, ids);
  });
  return byLesson;
}
