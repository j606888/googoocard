"use client";

import { queueStartHref } from "@/features/lessons/LessonDetail/attendanceQueue";
import Link from "next/link";
import { format } from "date-fns";
import { ChevronRight, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import DanceStyleDot from "@/components/DanceStyleDot";
import StatusTag from "@/components/StatusTag";
import ClassroomSwitcher from "../nav/ClassroomSwitcher";
import TodoBell, { openTodoBell } from "../TodoBell";
import { openGlobalSearch } from "../search/GlobalSearch";
import { timeLeftLabel } from "../lessons/lessonSchedule";
import type { AgendaRow } from "../lessons/useLessonAgenda";
import PeriodBookingDrawer from "../lessons/LessonDetail/BookingRoster/PeriodBookingDrawer";
import { useId, useState, type ReactNode } from "react";
import { formatMoney } from "@/lib/money";
import { isLegacyTodosApp } from "@/lib/inApp";
import type { Todos, TodoScope } from "@/store/slices/todos";
import { studentDetailHref } from "@/lib/studentNav";
import { cn } from "@/lib/utils";
import { AvatarImg } from "@/components/StudentAvatar";
import { useSettlementTodos } from "../settlement/SettlementLinks";
import NextLessonHero from "./NextLessonHero";
import OtherClassroomsLine from "./OtherClassroomsLine";
import UsualLessonCard from "./UsualLessonCard";
import {
  dayLabel,
  type MoneyRow,
  type RecentCheckIn,
  type TodayLesson,
  type TodoRow,
  type WeekDay,
} from "./today";
import { useToday } from "./useToday";

const checkHref = ({ period }: AgendaRow) => `/lessons/${period.lesson.id}/periods/${period.id}/check`;

/** 手機上大區塊之間的 8px 淺灰帶（不是框）；桌面兩欄並排，不需要。 */
const Band = () => <div aria-hidden="true" className="-mx-5 my-7 h-2 bg-band lg:hidden" />;

const HEADING = "mb-1 text-[17px] font-semibold text-ink lg:text-[13px] lg:text-ink-3";

/** 一個區塊：手機上前面隔一條淺灰帶，桌面同一欄裡往下排。 */
const Section = ({ id, title, aside, children }: { id: string; title: string; aside?: ReactNode; children: ReactNode }) => (
  <>
    <Band />
    <section aria-labelledby={id} className="lg:mb-9">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={id} className={HEADING}>
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  </>
);

/** 今天稍後的課：一列一堂，右邊文字「點名」。 */
const LaterRow = ({ row, now }: { row: AgendaRow; now: Date }) => {
  const { period, state } = row;
  const taken = Boolean(period.attendanceTakenAt);
  const when =
    state === "inClass"
      ? `上課中 · ${timeLeftLabel(new Date(period.endTime), now)}`
      : format(new Date(period.startTime), "HH:mm");
  return (
    <li className="flex min-h-14 items-center gap-3 py-2">
      <Link href={`/lessons/${period.lesson.id}`} className="flex min-w-0 flex-1 items-center gap-3">
        <DanceStyleDot style={period.lesson.danceStyle} />
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-medium text-ink">{period.lesson.name}</span>
          <span className="block truncate text-[13px] tabular-nums text-ink-3">
            {[when, period.lesson.location?.name].filter(Boolean).join(" · ")}
          </span>
        </span>
      </Link>
      {taken ? (
        <span className="shrink-0 text-[13px] text-ink-3">已點名</span>
      ) : (
        <Button asChild variant="text" size="sm">
          <Link href={checkHref(row)}>點名</Link>
        </Button>
      )}
    </li>
  );
};

const TodoLine = ({
  count,
  children,
  sub,
  chevron = "right",
  action,
}: {
  count: number | string;
  children: React.ReactNode;
  sub?: string;
  /** 換頁／開面板的列是 ›；原地展開的列是 ⌄／⌃。 */
  chevron?: "right" | "down" | "up";
  /** 右邊寫出下一步（「開始補」「補卡」「去收」），取代箭頭。 */
  action?: string;
}) => (
  <>
    <span className="min-w-7 shrink-0 text-xl font-semibold tabular-nums text-warning-800">{count}</span>
    <span className="min-w-0 flex-1">
      <span className="block text-[15px] text-ink">{children}</span>
      {sub && <span className="block truncate text-[13px] text-ink-3">{sub}</span>}
    </span>
    {action ? (
      <span className="shrink-0 text-[15px] font-semibold text-primary-800">{action}</span>
    ) : (
      <ChevronRight
        aria-hidden="true"
        className={cn(
          "size-4 shrink-0 text-ink-3 transition-transform",
          chevron === "down" && "rotate-90",
          chevron === "up" && "-rotate-90"
        )}
      />
    )}
  </>
);

const TODO_ROW = "flex min-h-13 w-full cursor-pointer items-center gap-3 py-2 text-left";

/**
 * 「N 堂還沒點名」：從最舊的那堂開始點；兩堂以上帶著隊伍（`?queue=`），
 * 點完一堂、結完帳，底部直接去下一堂（`attendanceQueue.ts`）。
 */
const OverdueRow = ({ rows }: { rows: AgendaRow[] }) => {
  const oldest = rows[0];
  if (!oldest) return null;
  const href =
    queueStartHref(rows.map((row) => ({ lessonId: row.period.lesson.id, periodId: row.period.id }))) ??
    checkHref(oldest);
  return (
    <li>
      <Link href={href} className={TODO_ROW}>
        <TodoLine
          count={rows.length}
          action={rows.length > 1 ? "開始補" : "補點名"}
          sub={[
            rows.length > 1 && "最早",
            dayLabel(new Date(oldest.period.startTime)),
            oldest.period.lesson.name,
            oldest.period.lesson.location?.name,
          ]
            .filter(Boolean)
            .join(" ")}
        >
          堂還沒點名
        </TodoLine>
      </Link>
    </li>
  );
};

/**
 * 「N 位學生已經沒卡」：原地展開是哪幾位，點名字進學生頁（那裡的橫幅有「賣卡」「複製提醒」）。
 * 不開鈴鐺——箭頭看起來要換頁，結果是遠處的面板彈出來蓋住主角卡。
 */
const RenewalRow = ({ row, renewals }: { row: TodoRow; renewals: Todos["needsRenewal"] }) => {
  const [open, setOpen] = useState(false);
  const listId = useId();
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((value) => !value)}
        className={TODO_ROW}
      >
        <TodoLine count={row.count} chevron={open ? "up" : "down"}>
          {row.text}
        </TodoLine>
      </button>
      {open && (
        <ul id={listId} className="pb-2 pl-10">
          {renewals.map((item) => (
            <li key={item.student.id}>
              <Link
                href={studentDetailHref(item.student.id, "/today")}
                className="-mx-2 flex min-h-12 items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-primary-50"
              >
                <AvatarImg src={item.student.avatarUrl} className="size-8 shrink-0 rounded-full object-cover" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] text-ink">{item.student.name}</span>
                  <span className="block truncate text-[13px] tabular-nums text-ink-3">
                    {[
                      `上次上課 ${format(new Date(item.lastAttendedAt), "M/d")}`,
                      item.lastRemindedAt
                        ? `已提醒 ${format(new Date(item.lastRemindedAt), "M/d")}`
                        : !item.lineBound && "未綁 LINE",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
};

/**
 * 待處理的幾列。「上了課沒扣卡」去補卡頁，「已經沒卡」原地展開名單（`RenewalRow`）；
 * 其餘（體驗後沒買卡、可能重複、LINE 認領）點下去開鈴鐺，停在同一個範圍與分頁。
 */
const TodoRows = ({
  rows,
  scope,
  renewals,
}: {
  rows: TodoRow[];
  scope: TodoScope;
  renewals: Todos["needsRenewal"];
}) => {
  const handleOpen = (row: TodoRow) => {
    // App 裡鈴鐺是隱藏的（待處理是原生畫面）：交給 App 開。
    if (!openTodoBell({ scope, tab: row.tab })) {
      // 舊版 App 只認得剛好等於 "app:todos" 的訊息（會忽略後面的參數，開全教室的要處理）。
      (window as { ReactNativeWebView?: { postMessage: (m: string) => void } }).ReactNativeWebView?.postMessage(
        isLegacyTodosApp(navigator.userAgent) ? "app:todos" : `app:todos?scope=${scope}&tab=${row.tab}`
      );
    }
  };
  return rows.map((row) =>
    row.key === "renewal" ? (
      <RenewalRow key={row.key} row={row} renewals={renewals} />
    ) : row.key === "unbound" ? (
      <li key={row.key}>
        <Link href="/payments/bind-cards" className={TODO_ROW}>
          <TodoLine count={row.count} sub={row.names} action="補卡">
            {row.text}
          </TodoLine>
        </Link>
      </li>
    ) : (
      <li key={row.key}>
        <button type="button" onClick={() => handleOpen(row)} className={TODO_ROW}>
          <TodoLine count={row.count}>{row.text}</TodoLine>
        </button>
      </li>
    )
  );
};

const TODAY_STATUS: Record<TodayLesson["status"], { text: string; className: string }> = {
  taken: { text: "已點名", className: "text-ink-3" },
  inClass: { text: "上課中", className: "font-semibold text-primary-800" },
  overdue: { text: "還沒點名", className: "font-semibold text-warning-800" },
  upcoming: { text: "還沒開始", className: "text-ink-3" },
};

/** 全教室今天的一堂課：時間、課名、老師，右邊是點名狀態。 */
const TodayLessonRow = ({ item }: { item: TodayLesson }) => {
  const { period, status } = item;
  const { lesson } = period;
  const base = `/lessons/${lesson.id}`;
  const href = status === "taken" ? `${base}/periods/${period.id}/check-success` : base;
  const state = TODAY_STATUS[status];
  return (
    <li>
      <Link href={href} className="flex min-h-13 items-center gap-3 py-2">
        <span className="w-11 shrink-0 text-[15px] tabular-nums text-ink-2">
          {format(new Date(period.startTime), "HH:mm")}
        </span>
        <DanceStyleDot style={lesson.danceStyle} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] text-ink">{lesson.name}</span>
          <span className="block truncate text-[13px] text-ink-3">
            {[lesson.location?.name, lesson.teachers.map((t) => t.name).join("、")].filter(Boolean).join(" · ")}
          </span>
        </span>
        <span className={`shrink-0 text-[13px] ${state.className}`}>{state.text}</span>
      </Link>
    </li>
  );
};

/** 「錢收齊了嗎」的一列：金額在前，整列去收款頁。 */
const MoneyLine = ({ row }: { row: MoneyRow }) => (
  <li>
    <Link href="/payments" className={TODO_ROW}>
      <span className="min-w-[76px] shrink-0 text-xl font-semibold tabular-nums text-warning-800">
        ${formatMoney(row.amount)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] text-ink">{row.title}</span>
        <span className="block truncate text-[13px] text-ink-3">{row.sub}</span>
      </span>
      <span className="shrink-0 text-[15px] font-semibold text-primary-800">{row.action}</span>
    </Link>
  </li>
);

/** 沒課的日子：這週每天幾堂（設計稿 Ops1）。今天是實心的那格；整條點下去看課程週曆。 */
const WeekStrip = ({ days }: { days: WeekDay[] }) => (
  <Link href="/lessons" aria-label="這週的課表" className="mb-4 flex gap-0.5 rounded-xl hover:bg-primary-50/60">
    {days.map((day) => (
      <span
        key={day.dateKey}
        className={cn(
          "flex flex-1 flex-col items-center gap-1 rounded-xl py-2",
          day.isToday ? "bg-primary-900 text-white" : "text-ink"
        )}
      >
        <span className={cn("text-xs", !day.isToday && "text-ink-3")}>{day.weekday}</span>
        <span className="text-base font-semibold tabular-nums">{day.day}</span>
        <span className={cn("h-4 text-xs font-semibold tabular-nums", !day.isToday && "text-primary-700")}>
          {day.count > 0 && `${day.count} 堂`}
        </span>
      </span>
    ))}
  </Link>
);

/** 剛簽到（設計稿 Ops2）：上課中最近用 LINE 自己簽到的幾位。小幫手不顯示「未付 $X」。 */
const RecentCheckIns = ({ items, showMoney }: { items: RecentCheckIn[]; showMoney: boolean }) => (
  <ul className="divide-y divide-line">
    {items.map((item) => (
      <li key={item.studentId} className="flex min-h-14 items-center gap-3 py-2">
        <AvatarImg src={item.avatarUrl} alt="" className="size-9 shrink-0 rounded-full object-cover" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-[15px] font-medium text-ink">{item.name}</span>
            {showMoney && item.unpaid > 0 && <StatusTag tone="warning">未付 ${formatMoney(item.unpaid)}</StatusTag>}
          </span>
          <span className="block truncate text-[13px] text-ink-3">{item.how}</span>
        </span>
        <span className="shrink-0 text-[13px] tabular-nums text-ink-3">{item.time}</span>
      </li>
    ))}
  </ul>
);

const QUICK_LINK =
  "inline-flex min-h-11 items-center rounded-xl bg-primary-50 px-3.5 text-[15px] font-medium text-primary-900 hover:bg-primary-100";

/**
 * 「今天」：登入後的第一頁。先回答「現在要做什麼」——下一堂課是唯一的主角
 * （時間放大、唯一的實心按鈕），再來才是錢和還要處理的事。不包框、不放色塊
 * （去框線改版，~/.claude/plans/quiet-redesign.md §3.1）。
 * 手機與桌面同一棵樹（docs/ui-responsive.md L1）：桌面只是把下半部排成兩欄，
 * 教室切換與鈴鐺在側欄，所以頁首那一排只在手機出現。
 *
 * 照身分排（每日營運改版 S4，設計稿 Role1–3）——誰看到哪些區塊見 `useToday()`：
 * 管理員看錢收齊沒＋全教室；老師看自己的課；小幫手只有點名，整頁沒有金額。
 */
const TodayScreen = () => {
  const today = useToday();
  const settlements = useSettlementTodos();
  const { view, now, role } = today;
  const [booking, setBooking] = useState(false);
  const location = view.hero?.period.lesson.location?.name;
  const isAdmin = role === "admin";
  const showMoney = role !== "assistant";

  const subline = [
    today.dateLabel,
    location,
    isAdmin && view.allToday.length > 0
      ? `全教室今天 ${view.allToday.length} 堂`
      : today.todayCount !== null &&
        (today.todayCount > 0 ? `今天${role === "assistant" ? "協助" : "教"} ${today.todayCount} 堂` : "今天沒有課"),
  ]
    .filter(Boolean)
    .join(" · ");

  const moneySection = (today.money.length > 0 || settlements.length > 0) && (
    <Section key="money" id="money-heading" title={isAdmin ? "錢收齊了嗎" : "要收的錢"}>
      <ul className="divide-y divide-line">
        {today.money.map((row) => (
          <MoneyLine key={row.key} row={row} />
        ))}
        {settlements.map((row) => (
          <li key={row.key}>
            <Link href={row.href} className={TODO_ROW}>
              <TodoLine count={row.count} sub={row.sub} action="去結算">
                {row.text}
              </TodoLine>
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
  const todoSection = (today.overdue.length > 0 || today.todoRows.length > 0) && (
    <Section key="todo" id="todo-heading" title={role === "teacher" ? "我的課還要處理" : "還要處理"}>
      <ul className="divide-y divide-line">
        <OverdueRow rows={today.overdue} />
        <TodoRows rows={today.todoRows} scope={today.scope} renewals={today.renewals} />
      </ul>
    </Section>
  );
  const classroomSection = isAdmin && view.allToday.length > 0 && (
    <Section
      key="classroom"
      id="classroom-heading"
      title="今天的課"
      aside={<span className="text-[13px] text-ink-3">全教室</span>}
    >
      <ul className="divide-y divide-line">
        {view.allToday.map((item) => (
          <TodayLessonRow key={item.period.id} item={item} />
        ))}
      </ul>
    </Section>
  );
  // 管理員：這個月收到多少；老師：這個月我的薪資（盤點 F3）。小幫手沒有。
  const monthSection =
    isAdmin && today.monthReceived !== null ? (
      <Section key="month" id="month-heading" title="這個月">
        <Link href="/payments?tab=confirmed" className={TODO_ROW}>
          <span className="min-w-0 flex-1 text-[15px] text-ink-2">
            收到 <b className="font-semibold tabular-nums text-ink">${formatMoney(today.monthReceived)}</b>
          </span>
          <span className="shrink-0 text-[15px] font-semibold text-primary-800">看每一筆</span>
        </Link>
      </Section>
    ) : today.myPay ? (
      <Section key="month" id="month-heading" title="這個月">
        <Link href={`/teachers/${today.myPay.teacherId}?tab=pay`} className={TODO_ROW}>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] text-ink-2">
              我的薪資{" "}
              <b className="font-semibold tabular-nums text-ink">${formatMoney(today.myPay.amount)}</b>
            </span>
            <span className="block text-[13px] text-ink-3">點過名的 {today.myPay.lessons} 堂 · 月底還會再加</span>
          </span>
          <span className="shrink-0 text-[15px] font-semibold text-primary-800">看明細</span>
        </Link>
      </Section>
    ) : null;
  const quickSection = showMoney && (
    <Section key="quick" id="quick-heading" title="常用">
      <div className="mt-1 flex flex-wrap gap-2">
        <Link href="/students?new=1" className={QUICK_LINK}>
          新增學生
        </Link>
        <Link href="/payments" className={QUICK_LINK}>
          收款
        </Link>
        <Link href="/lessons/new" className={QUICK_LINK}>
          開新課
        </Link>
        <Link href="/lessons?view=month" className={QUICK_LINK}>
          月曆
        </Link>
      </div>
    </Section>
  );
  const note =
    role === "assistant"
      ? "點完名就沒事了。收錢、補卡交給老師，這裡不會出現金額。"
      : role === "teacher"
        ? "只列你教的課。別人的課、全教室的收入不放在這裡。"
        : null;

  // 桌面兩欄：左邊是要動手的（錢、還要處理），右邊是看的（今天的課、這個月、常用）。
  const left = [moneySection, todoSection].filter(Boolean);
  const right = [classroomSection, monthSection, quickSection].filter(Boolean);
  const hero = view.hero;

  return (
    <div className="flex flex-col px-5 pb-10 lg:max-w-[1180px] lg:px-12 lg:pt-9">
      <div data-in-app="hide" className="flex h-12 items-center lg:hidden">
        <ClassroomSwitcher />
        <Button
          variant="ghost"
          size="icon"
          aria-label="搜尋學生、課程、卡號"
          onClick={openGlobalSearch}
          className="ml-auto text-neutral-700"
        >
          <Search className="size-5.5" />
        </Button>
        <TodoBell className="" />
      </div>

      <header className="mt-1 flex flex-col-reverse gap-0.5 lg:mt-0 lg:flex-row lg:items-baseline lg:justify-between">
        <h1 className="min-h-9 text-[28px] font-semibold leading-9 tracking-[-0.01em] text-ink lg:text-[26px]">
          {today.greeting && `${today.greeting}${today.name ? `，${today.name}` : ""}`}
        </h1>
        <p className="min-h-5 text-[13px] text-ink-3 lg:text-sm">{subline}</p>
      </header>
      <OtherClassroomsLine currentId={today.classroomId} />

      <div className="mt-7 lg:mt-10">
        {today.isLoading ? (
          <Skeleton aria-busy="true" className="h-56 w-full rounded-2xl" />
        ) : (
          <>
            {today.weekDays.length > 0 && <WeekStrip days={today.weekDays} />}
            <UsualLessonCard lessons={today.usual} />
            {/* 有「今天還沒開」的卡時，「接下來沒有排課」那張空的主角卡就不用了。 */}
            {(hero || today.usual.length === 0) && (
              <NextLessonHero
                row={hero}
                now={now}
                isToday={view.heroIsToday}
                due={today.heroDue}
                onBook={() => setBooking(true)}
              />
            )}
            {view.later.length > 0 && (
              <ul aria-label="今天稍後的課" className="divide-y divide-line border-b border-line">
                {view.later.map((row) => (
                  <LaterRow key={row.period.id} row={row} now={now} />
                ))}
              </ul>
            )}
            {today.recent.length > 0 && (
              <section aria-labelledby="recent-heading" className="mt-6">
                <h2 id="recent-heading" className={HEADING}>
                  剛簽到
                </h2>
                <RecentCheckIns items={today.recent} showMoney={showMoney} />
              </section>
            )}
          </>
        )}
      </div>

      <div className="lg:mt-9 lg:grid lg:grid-cols-2 lg:gap-x-16">
        <div>{left}</div>
        <div>{right}</div>
      </div>
      {note && !today.isLoading && <p className="mt-6 text-[13px] leading-5 text-ink-3">{note}</p>}

      {hero && (
        <PeriodBookingDrawer
          lessonId={hero.period.lesson.id}
          periodId={hero.period.id}
          excludeIds={hero.period.attendeeIds}
          open={booking}
          onClose={() => setBooking(false)}
        />
      )}
    </div>
  );
};

export default TodayScreen;
