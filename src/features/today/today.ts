import { differenceInCalendarDays, format } from "date-fns";
import type { AgendaPeriod, UsualLesson } from "@/store/slices/lessons";
import type { ScheduleEventDraft } from "@/store/slices/scheduleEvents";
import type { Todos } from "@/store/slices/todos";
import { agendaRows, type AgendaRow } from "../lessons/useLessonAgenda";
import { isMyLesson } from "../lessons/lessonSeries";
import { relativeDayLabel, timeLeftLabel } from "../lessons/lessonSchedule";

/**
 * 「今天」頁的純推導：哪一堂是主角、今天還有哪些、哪些還沒點名、待處理怎麼講。
 * 資料是 `GET /api/lessons/agenda`（同課程列表），元件每 30 秒換一次 `now`。
 */

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

export const greeting = (now: Date): string => {
  const hour = now.getHours();
  if (hour >= 5 && hour < 11) return "早安";
  if (hour >= 11 && hour < 18) return "午安";
  return "晚安";
};

/** 「11/26（四）」 */
export const dayLabel = (date: Date): string =>
  `${format(date, "M/d")}（${WEEKDAYS[date.getDay()]}）`;

const isSameDay = (iso: string, now: Date) => differenceInCalendarDays(new Date(iso), now) === 0;

/** 今天的一堂課與它的點名狀態（管理員的「全教室」區塊）。 */
export interface TodayLesson {
  period: AgendaPeriod;
  status: "taken" | "inClass" | "overdue" | "upcoming";
}

export interface TodayView {
  /** 有自己的課就只看自己的（我教的＋我當小幫手的），沒有才看全教室。 */
  scope: "mine" | "all";
  /** 主角：上課中還沒點名的 → 不然就是下一堂。沒有排課是 null。 */
  hero: AgendaRow | null;
  /** 主角是不是今天的課——只有今天的課才給「開始點名」，免得點到別天。 */
  heroIsToday: boolean;
  /** 今天其他還沒結束的課（含上課中已點名的）。 */
  later: AgendaRow[];
  /** 已經下課、還沒點名的，舊的在前。 */
  overdue: AgendaRow[];
  /** 全教室：已經下課、還沒點名的（不分是不是我的課）。 */
  allOverdue: AgendaRow[];
  /** 全教室今天的每一堂（上完的也在），照時間排。 */
  allToday: TodayLesson[];
}

export const buildToday = (
  periods: AgendaPeriod[],
  now: Date,
  myTeacherId: number | null,
  /** 管理員：自己接下來沒課時，主角改成全教室的下一堂（不然會寫「沒有排課」，其實明天教室有課）。 */
  wholeClassroom = false
): TodayView => {
  const all = agendaRows(periods, now);
  const own =
    myTeacherId === null ? [] : all.filter(({ period }) => isMyLesson(period.lesson, myTeacherId));
  const scope = own.length > 0 ? "mine" : "all";
  const rows = scope === "mine" ? own : all;

  const overdue = rows.filter((row) => row.state === "overdue");
  const ownActive = rows.filter((row) => row.state !== "overdue");
  const active =
    ownActive.length === 0 && wholeClassroom ? all.filter((row) => row.state !== "overdue") : ownActive;
  const hero =
    active.find((row) => row.state === "inClass" && !row.period.attendanceTakenAt) ??
    active.find((row) => row.state === "upcoming") ??
    null;

  const t = now.getTime();
  const allToday = periods
    .filter((period) => isSameDay(period.startTime, now))
    .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime() || a.id - b.id)
    .map((period): TodayLesson => {
      const start = new Date(period.startTime).getTime();
      const end = new Date(period.endTime).getTime();
      const status = period.attendanceTakenAt
        ? "taken"
        : start > t
          ? "upcoming"
          : t < end
            ? "inClass"
            : "overdue";
      return { period, status };
    });

  return {
    scope,
    hero,
    heroIsToday: hero !== null && isSameDay(hero.period.startTime, now),
    later: active.filter((row) => row !== hero && isSameDay(row.period.startTime, now)),
    overdue,
    allOverdue: all.filter((row) => row.state === "overdue"),
    allToday,
  };
};

/**
 * 主角卡的「這堂的準備」：誰會來、來了幾個。只列有數字的；全部是 0 就退回名單人數。
 * 「整期 6 · 預計會來 3 · 體驗 2 · 已自助簽到 4」
 */
export const prepParts = (period: AgendaPeriod): string[] => {
  const arrived = period.attendeeIds.length;
  const parts = [
    period.enrolledCount > 0 && `整期 ${period.enrolledCount}`,
    period.bookingCount > 0 && `預計會來 ${period.bookingCount}`,
    period.trialCount > 0 && `體驗 ${period.trialCount}`,
    period.selfCheckInCount > 0
      ? `已自助簽到 ${period.selfCheckInCount}`
      : arrived > 0 && `已簽到 ${arrived}`,
  ].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts : [`名單 ${period.lesson.studentCount} 位學生`];
};

/** 主角卡上的小標：「上課中 · 還有 20 分鐘」「下一堂 · 還有 42 分鐘」「下一堂 · 明天（五）」。 */
export const heroBadge = ({ period, state }: AgendaRow, now: Date): string => {
  if (state === "inClass") return `上課中 · ${timeLeftLabel(new Date(period.endTime), now)}`;
  const start = new Date(period.startTime);
  return isSameDay(period.startTime, now)
    ? `下一堂 · ${timeLeftLabel(start, now)}`
    : `下一堂 · ${relativeDayLabel(start, now)}`;
};

/** 「第 6 期 · 第 3 / 6 堂」；持續開課的課沒有總堂數，沒歸課種的沒有期數。 */
export const termProgressLabel = (period: AgendaPeriod): string => {
  const { termNumber, kind, totalPeriods } = period.lesson;
  const session =
    kind === "fixed" && totalPeriods > 1
      ? `第 ${period.number} / ${totalPeriods} 堂`
      : `第 ${period.number} 堂`;
  return termNumber ? `第 ${termNumber} 期 · ${session}` : session;
};

/** 今天有幾堂自己的課（上完的也算）。資料是 `GET /api/me/lessons`。 */
export const countToday = (periods: { startTime: string }[], now: Date): number =>
  periods.filter((period) => isSameDay(period.startTime, now)).length;

export interface TodoRow {
  key: "unpaid" | "unbound" | "renewal" | "trial" | "duplicates" | "claims";
  /** 是哪幾位（「家伃、育誠、阿利」）；未付款、同名那幾列沒有。 */
  names?: string;
  count: number;
  /** 數字後面那句話：「筆未付款」「位學生已經沒卡」。 */
  text: string;
  /** 點下去鈴鐺開哪一頁：要處理（要補的）或提醒（要追蹤的）。 */
  tab: "urgent" | "reminders";
}

type TodoCounts = Pick<
  Todos,
  | "unpaidCards"
  | "unpaidDropIns"
  | "unpaidEnrollments"
  | "unboundAttendance"
  | "needsRenewal"
  | "trialFollowUps"
  | "possibleDuplicates"
  | "lineSelfClaims"
>;

/**
 * 今天頁「待處理」的列：一種一列，數字獨立出來（琥珀大字），各自點得進去。
 * 給的是哪個範圍的待處理（我的課／全教室）就算哪個範圍。
 * 「還沒點名」不在這裡——它來自課程議程（`buildToday().overdue`），
 * 跟課程列表頂部的提醒同一個定義。
 */
export const todoRows = (todos: TodoCounts): TodoRow[] => {
  const unpaid =
    todos.unpaidCards.length + (todos.unpaidDropIns?.length ?? 0) + (todos.unpaidEnrollments?.length ?? 0);
  const all: TodoRow[] = [
    { key: "unpaid", count: unpaid, text: "筆未付款", tab: "urgent" },
    {
      key: "unbound",
      count: todos.unboundAttendance.length,
      text: "筆上了課沒扣卡",
      tab: "urgent",
      names: nameList(todos.unboundAttendance.map((item) => item.student.name)),
    },
    { key: "renewal", count: todos.needsRenewal.length, text: "位學生已經沒卡", tab: "reminders" },
    { key: "trial", count: todos.trialFollowUps.length, text: "位體驗後還沒買卡", tab: "reminders" },
    { key: "duplicates", count: todos.possibleDuplicates.length, text: "組同名學員可能重複", tab: "reminders" },
    { key: "claims", count: todos.lineSelfClaims?.length ?? 0, text: "位學生自己綁了 LINE，等你確認", tab: "reminders" },
  ];
  return all.filter((row) => row.count > 0);
};

/* ── 分角色的主頁（每日營運改版 S4，設計稿 Role1–3、Ops1、Ops2） ── */

/** 今天頁照這三種身分排：管理員看全教室與錢，老師看自己的課，小幫手只管點名。 */
export type TodayRole = "admin" | "teacher" | "assistant";
export const todayRole = (role: string | null | undefined): TodayRole =>
  role === "owner" || role === "admin" ? "admin" : role === "assistant" ? "assistant" : "teacher";

/** 「Mosian、育誠」「Mosian、育誠、Carly 等 5 人」——同一個人只列一次。 */
export const nameList = (names: string[], max = 3): string => {
  const unique = [...new Set(names)];
  return unique.length > max ? `${unique.slice(0, max).join("、")} 等 ${unique.length} 人` : unique.join("、");
};

type UnpaidRowItem = { student: { id: number; name: string }; amount: number; days: number };

/** 「錢收齊了嗎」的一列：金額在前（琥珀大字），點下去到收款頁。 */
export interface MoneyRow {
  key: "today" | "earlier";
  amount: number;
  title: string;
  sub: string;
  action: string;
}

/**
 * 收款頁的兩組（`unpaidGroups()`）各濃縮成一列：
 * 「$700 今天下課要收 · Mosian、育誠」「$4,000 之前欠的 · 2 人 · 最久 16 天 · 李小娜」。沒有錢的那組不列。
 */
export const moneyRows = (groups: { today: UnpaidRowItem[]; earlier: UnpaidRowItem[] }): MoneyRow[] => {
  const sum = (items: UnpaidRowItem[]) => items.reduce((total, item) => total + item.amount, 0);
  const rows: MoneyRow[] = [];
  if (groups.today.length > 0) {
    rows.push({
      key: "today",
      amount: sum(groups.today),
      title: "今天下課要收",
      sub: nameList(groups.today.map((item) => item.student.name)),
      action: "去收",
    });
  }
  if (groups.earlier.length > 0) {
    const oldest = groups.earlier.reduce((a, b) => (b.days > a.days ? b : a));
    rows.push({
      key: "earlier",
      amount: sum(groups.earlier),
      title: `之前欠的 · ${new Set(groups.earlier.map((item) => item.student.id)).size} 人`,
      sub: `最久 ${oldest.days} 天 · ${oldest.student.name}`,
      action: "看",
    });
  }
  return rows;
};

/**
 * 主角那一堂還沒收的錢（「$700 · 2 人下課要付」）：那堂的未付單堂、在那堂被扣過的未付卡、
 * 那門課的未付整期。給的是哪個範圍的待處理都可以——反正只挑這一堂的。
 */
export const periodDue = (
  todos: Pick<Todos, "unpaidCards" | "unpaidDropIns" | "unpaidEnrollments">,
  period: { id: number; lesson: { id: number } }
): { amount: number; people: number } => {
  const dues = [
    ...todos.unpaidCards
      .filter((card) => (card.usedIn ?? []).some((use) => use.lessonPeriodId === period.id))
      .map((card) => ({ studentId: card.student.id, amount: card.finalPrice })),
    ...(todos.unpaidDropIns ?? [])
      .filter((charge) => charge.lessonPeriodId === period.id)
      .map((charge) => ({ studentId: charge.student.id, amount: charge.amount })),
    ...(todos.unpaidEnrollments ?? [])
      .filter((enrollment) => enrollment.lessonId === period.lesson.id)
      .map((enrollment) => ({ studentId: enrollment.student.id, amount: enrollment.price })),
  ];
  return {
    amount: dues.reduce((total, due) => total + due.amount, 0),
    people: new Set(dues.map((due) => due.studentId)).size,
  };
};

/** 一週課表條的一天（設計稿 Ops1）。 */
export interface WeekDay {
  dateKey: string;
  /** 「日」「一」… */
  weekday: string;
  /** 幾號 */
  day: number;
  /** 那天幾堂課（已經照範圍篩過）。 */
  count: number;
  isToday: boolean;
}

/**
 * 沒課的日子上面那條：這週（週日到週六）每天幾堂。`weekStart` 是那週週日的 YYYY-MM-DD
 * （`taipeiWeekStartKey()`），`dateKeyOf` 把上課時間換成台北日期。
 */
export const weekStrip = (
  periods: { startTime: string }[],
  weekStart: string,
  todayKey: string,
  dateKeyOf: (date: Date) => string
): WeekDay[] => {
  const counts = new Map<string, number>();
  for (const period of periods) {
    const key = dateKeyOf(new Date(period.startTime));
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const [year, month, day] = weekStart.split("-").map(Number);
  return WEEKDAYS.map((weekday, offset) => {
    const date = new Date(Date.UTC(year, month - 1, day + offset));
    const dateKey = date.toISOString().slice(0, 10);
    return { dateKey, weekday, day: date.getUTCDate(), count: counts.get(dateKey) ?? 0, isToday: dateKey === todayKey };
  });
};

type CheckInRecord = {
  studentId: number;
  studentName: string;
  studentAvatarUrl: string;
  source?: "TEACHER" | "STUDENT";
  checkedInAt?: string;
  cardName?: string | null;
  remainingSessions?: number | null;
  cardUnpaidAmount?: number;
  dropIn?: { amount: number; optionName: string | null; isPaid: boolean } | null;
  enrollment?: { isPaid: boolean; price: number } | null;
};

/** 「剛簽到」的一列（設計稿 Ops2）。 */
export interface RecentCheckIn {
  studentId: number;
  name: string;
  avatarUrl: string;
  /** 「進階6堂 · 剩 2」「選了單堂・進階」「整期」「還沒決定怎麼付」 */
  how: string;
  /** 這筆還沒收的錢；付清或不用付是 0。 */
  unpaid: number;
  /** 「20:26」 */
  time: string;
}

/**
 * 上課中、還沒點名時，最近用 LINE 自己簽到的幾位（新的在上）——老師抬頭就知道誰剛到、怎麼付。
 * `remainingSessions` 已經是扣完這堂之後的數字（自助簽到當下就扣卡）。
 */
export const recentCheckIns = (records: CheckInRecord[], limit = 3): RecentCheckIn[] =>
  records
    .filter((record): record is CheckInRecord & { checkedInAt: string } => record.source === "STUDENT" && Boolean(record.checkedInAt))
    .sort((a, b) => new Date(b.checkedInAt).getTime() - new Date(a.checkedInAt).getTime())
    .slice(0, limit)
    .map((record) => ({
      studentId: record.studentId,
      name: record.studentName,
      avatarUrl: record.studentAvatarUrl,
      how: record.enrollment
        ? "整期"
        : record.dropIn
          ? `選了${record.dropIn.optionName ? `單堂・${record.dropIn.optionName}` : "單堂"}`
          : record.cardName
            ? `${record.cardName} · 剩 ${record.remainingSessions ?? 0}`
            : "還沒決定怎麼付",
      unpaid: record.enrollment
        ? record.enrollment.isPaid ? 0 : record.enrollment.price
        : record.dropIn
          ? record.dropIn.isPaid ? 0 : record.dropIn.amount
          : record.cardUnpaidAmount ?? 0,
      time: format(new Date(record.checkedInAt), "HH:mm"),
    }));

/* ── 平常有課、今天還沒開（設計稿 Quick1–2，src/service/usualLessons.ts） ── */

/** 「日」：這堂平常是星期幾。 */
export const usualWeekday = (item: Pick<UsualLesson, "startTime">): string =>
  WEEKDAYS[new Date(item.startTime).getDay()];

/** 「平常週日有課，今天還沒開」 */
export const usualCardTitle = (lessons: Pick<UsualLesson, "startTime">[]): string =>
  lessons.length > 0 ? `平常週${usualWeekday(lessons[0])}有課，今天還沒開` : "";

/** 「台南 · 上次 11/29」 */
export const usualMeta = (item: Pick<UsualLesson, "location" | "lastStartTime">): string =>
  [item.location?.name, `上次 ${format(new Date(item.lastStartTime), "M/d")}`].filter(Boolean).join(" · ");

/**
 * 「今天不上課」要建的停課：同舞種＋同分部的併成一筆（停課本來就蓋住那個舞種、分部的整天），
 * 標題寫課名，學生在 LINE 課表看得懂是哪堂。
 */
export const usualCloseEvents = (
  lessons: Pick<UsualLesson, "lessonName" | "startTime" | "danceStyle" | "location">[]
): ScheduleEventDraft[] => {
  const groups = new Map<string, ScheduleEventDraft & { names: string[] }>();
  for (const item of lessons) {
    const key = `${item.danceStyle.id}|${item.location?.id ?? ""}`;
    const group = groups.get(key) ?? {
      kind: "closed",
      startDate: format(new Date(item.startTime), "yyyy-MM-dd"),
      danceStyleId: item.danceStyle.id,
      locationId: item.location?.id ?? null,
      names: [],
    };
    group.names.push(item.lessonName);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ names, ...draft }) => ({ ...draft, title: `${names.join("、")} 停課` }));
};
