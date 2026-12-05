import {
  Lesson,
  Period,
  useGetPeriodBookingsQuery,
  useResetAttendanceMutation,
} from "@/store/slices/lessons";
import AddPeriodForm from "./AddPeriodForm";
import EditPeriodTimeForm from "./EditPeriodTimeForm";
import { differenceInCalendarDays, endOfDay, format, isToday } from "date-fns";
import Menu from "@/components/Menu";
import {
  ChevronRight,
  EllipsisVertical,
  Trash,
  Eraser,
  PencilLine,
  CalendarCog,
  ClipboardList,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { useDeletePeriodMutation } from "@/store/slices/lessons";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import KiwiMascot from "@/components/KiwiMascot";
import { formatMoney } from "@/lib/money";
import { buildTimeline } from "../termPage";
import { scheduleDeviationLabel, usualSchedule, type UsualSchedule } from "./usualSchedule";

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

/** 手機上一開始露出幾列已上的堂；更早的收在「看更早的 N 堂」。 */
const RECENT_SHOWN = 5;

const byStart = (a: Period, b: Period) =>
  new Date(a.startTime).getTime() - new Date(b.startTime).getTime() || a.id - b.id;

// 月日不補零，跟今天頁、點名頁、收款卡片同一種寫法。
const dateLabel = (date: Date) => `${format(date, "M/d")}（${WEEKDAYS[date.getDay()]}）`;

const monthLabel = (date: Date) =>
  date.getFullYear() === new Date().getFullYear() ? `${date.getMonth() + 1} 月` : format(date, "yyyy 年 M 月");

/** 照月份分組，順序跟傳進來的一樣。 */
const groupByMonth = (periods: Period[]) => {
  const months: { key: string; label: string; periods: Period[] }[] = [];
  for (const period of periods) {
    const start = new Date(period.startTime);
    const key = format(start, "yyyy-MM");
    let month = months.at(-1);
    if (!month || month.key !== key) {
      month = { key, label: monthLabel(start), periods: [] };
      months.push(month);
    }
    month.periods.push(period);
  }
  return months;
};

/** 跟平常不一樣的那一堂：一個淡黃小標籤（「改週三 20:00」「20:00 開始」）。 */
const DeviationTag = ({ period, usual }: { period: Period; usual: UsualSchedule | null }) => {
  const label = scheduleDeviationLabel(period, usual);
  if (!label) return null;
  return (
    <span className="shrink-0 rounded-[5px] bg-warning-100 px-1.5 py-px text-[11px] font-medium text-warning-900">
      {label}
    </span>
  );
};

/**
 * 手機「時段」分頁（2026-12 改版）：最上面是下一堂（大顆點名＋預計會來幾人），接著一行
 * 「已上幾堂 · 平均 · 收入」＋加一堂，再來是已上的堂，新的在上、照月份分組。平常的時間在課名下
 * 講過一次，列上只寫日期；不一樣的那堂才多一個小標籤。整列點下去就是那堂的點名紀錄。
 */
const PeriodSection = ({
  lesson,
  periods: unsortedPeriods,
  headcounts,
  revenues,
  note,
}: {
  /** 「已上 9 堂 · 平均 7.4 人 · 累計 $20,825」。 */
  note?: React.ReactNode;
  lesson: Lesson;
  periods: Period[];
  /** Attended count per period id (taken periods only). */
  headcounts: Map<number, number>;
  /** Revenue per period id (taken periods only) — empty while it loads. */
  revenues: Map<number, number>;
}) => {
  const [showEarlier, setShowEarlier] = useState(false);
  const [showLater, setShowLater] = useState(false);
  const periods = useMemo(() => [...unsortedPeriods].sort(byStart), [unsortedPeriods]);
  const usual = useMemo(() => usualSchedule(periods), [periods]);
  const focusId = buildTimeline(periods, { now: new Date() }).focusId;
  const focusIndex = periods.findIndex((p) => p.id === focusId);
  const focus = focusIndex === -1 ? null : periods[focusIndex];
  const dueBy = endOfDay(new Date()).getTime();

  // 已上的（含過期還沒點的）新的在上；還沒到的收在下一堂卡片下面。
  const past = periods.filter((p) => p.id !== focusId && (p.attendanceTakenAt || new Date(p.startTime).getTime() <= dueBy)).reverse();
  const later = periods.filter((p) => p.id !== focusId && !p.attendanceTakenAt && new Date(p.startTime).getTime() > dueBy);
  const shownPast = showEarlier ? past : past.slice(0, RECENT_SHOWN);
  const hiddenPast = past.slice(shownPast.length);
  const hiddenMonths = [...new Set(hiddenPast.map((p) => monthLabel(new Date(p.startTime))))];
  const numberOf = (period: Period) => periods.indexOf(period) + 1;

  return (
    <div className="flex flex-col px-5 pt-4">
      {periods.length === 0 ? (
        <>
          <div className="flex justify-end">
            <AddPeriodForm lessonId={lesson.id} periods={periods} />
          </div>
          <div className="flex flex-col items-center gap-2 py-8">
            <KiwiMascot pose="stand-34" className="w-20" />
            <p className="text-sm text-neutral-600">還沒有排任何時段</p>
          </div>
        </>
      ) : (
        <>
          {focus && (
            <ol>
              <FocusPeriodCard period={focus} number={focusIndex + 1} usual={usual} />
            </ol>
          )}
          {later.length > 0 && (
            <>
              <Button
                variant="ghost"
                size="sm"
                className="mt-1 self-start px-2 text-primary-900"
                aria-expanded={showLater}
                onClick={() => setShowLater(!showLater)}
              >
                {showLater ? "收起之後的時段" : `之後還有 ${later.length} 堂`}
              </Button>
              {showLater && (
                <ol className="flex flex-col">
                  {later.map((period) => (
                    <PeriodRow key={period.id} period={period} number={numberOf(period)} usual={usual} />
                  ))}
                </ol>
              )}
            </>
          )}

          <div className="mt-3 flex items-center justify-between gap-3">
            <p className="min-w-0 text-[13px] tabular-nums text-ink-3">{note}</p>
            <AddPeriodForm lessonId={lesson.id} periods={periods} />
          </div>

          {groupByMonth(shownPast).map((month) => (
            <section key={month.key} aria-label={month.label}>
              <h4 className="pt-3 pb-1 text-[13px] font-bold text-ink-2">{month.label}</h4>
              <ol className="flex flex-col">
                {month.periods.map((period) => (
                  <PeriodRow
                    key={period.id}
                    period={period}
                    number={numberOf(period)}
                    usual={usual}
                    attended={headcounts.get(period.id)}
                    revenue={revenues.get(period.id)}
                  />
                ))}
              </ol>
            </section>
          ))}
          {hiddenPast.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="mt-1 self-start px-2 text-primary-900"
              onClick={() => setShowEarlier(true)}
            >
              看更早的 {hiddenPast.length} 堂
              {hiddenMonths.length > 0 && hiddenMonths.length <= 2 && `（${hiddenMonths.join("、")}）`}
            </Button>
          )}
        </>
      )}
    </div>
  );
};

/**
 * Desktop: one dense line per period, grouped by month.
 * Fixed-term lessons read like a timetable — oldest first, so the periods
 * already taught sit above the ones still to come (a term is at most a handful
 * of periods). Ongoing lessons grow without end, so they stay newest first.
 * 下一堂（大顆點名＋預計會來）放在最上面，跟手機同一張卡。
 */
export const PeriodColumn = ({
  lesson,
  periods: unsortedPeriods,
  headcounts,
  activePeriodId,
  onViewRecord,
  revenues,
  note,
  className = "",
}: {
  /** 標題下的一行灰字：這一期上到哪、平均幾人、收多少。 */
  note?: React.ReactNode;
  lesson: Lesson;
  periods: Period[];
  /** Attended count per period id (taken periods only). */
  headcounts: Map<number, number>;
  /** 桌面「時段」分頁：每堂收入（已點名的堂）。給了就多一欄收入、列變寬。 */
  revenues?: Map<number, number>;
  /** The period whose record is open in the side sheet. */
  activePeriodId?: number | null;
  /** Open a taken period's record in place instead of navigating to its page. */
  onViewRecord?: (periodId: number) => void;
  className?: string;
}) => {
  const periods = useMemo(() => [...unsortedPeriods].sort(byStart), [unsortedPeriods]);
  const usual = useMemo(() => usualSchedule(periods), [periods]);
  const firstPendingPeriodId = periods.find((period) => !period.attendanceTakenAt)?.id;
  const focusId = buildTimeline(periods, { now: new Date() }).focusId;
  const focusIndex = periods.findIndex((p) => p.id === focusId);
  const months = groupByMonth(lesson.kind === "fixed" ? periods : [...periods].reverse());

  return (
    <section
      aria-labelledby="period-column-title"
      className={`flex flex-col ${className}`}
    >
      <div className="flex items-center justify-between pb-1">
        <div className="min-w-0">
          <h2 id="period-column-title" className="text-[17px] font-semibold text-ink">
            時段 <span className="font-normal text-ink-3">{periods.length} 堂</span>
          </h2>
          {note && <p className="mt-0.5 text-[13px] tabular-nums text-ink-3">{note}</p>}
        </div>
        <AddPeriodForm lessonId={lesson.id} periods={periods} />
      </div>
      {focusIndex !== -1 && (
        <ol className="mt-1 max-w-md">
          <FocusPeriodCard period={periods[focusIndex]} number={focusIndex + 1} usual={usual} />
        </ol>
      )}
      {periods.length === 0 ? (
        <p className="py-6 text-sm text-ink-3">還沒有排任何時段</p>
      ) : (
        <div className="-mx-2.5 min-h-0 flex-1 overflow-y-auto px-2.5 pb-3">
          {months.map((month) => {
            const counts = month.periods
              .map((p) => headcounts.get(p.id))
              .filter((n): n is number => n !== undefined);
            const average =
              counts.length > 0 ? (counts.reduce((a, b) => a + b, 0) / counts.length).toFixed(1) : null;
            return (
              <div key={month.key}>
                <div className="sticky top-0 z-[1] flex items-baseline justify-between bg-white px-1.5 pt-3.5 pb-1.5">
                  <span className="text-[13px] font-bold text-neutral-900">{month.label}</span>
                  <span className="text-xs text-neutral-500">
                    {month.periods.length} 堂{average && ` · 平均 ${average} 人`}
                  </span>
                </div>
                <ol>
                  {month.periods.map((period) => (
                    <DensePeriodRow
                      key={period.id}
                      period={period}
                      usual={usual}
                      attended={headcounts.get(period.id)}
                      canCheck={period.id === firstPendingPeriodId}
                      active={period.id === activePeriodId}
                      onViewRecord={onViewRecord}
                      revenue={revenues ? (revenues.get(period.id) ?? null) : undefined}
                    />
                  ))}
                </ol>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};

const MENU_ITEM =
  "flex gap-2 items-center rounded-lg px-2.5 py-2 text-sm text-neutral-700 hover:bg-neutral-100 cursor-pointer";

/** Everything a period row can do — shared by the phone list and the desktop column. */
const usePeriodActions = (period: Period, onViewRecord?: (periodId: number) => void) => {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editTimeOpen, setEditTimeOpen] = useState(false);
  const router = useRouter();
  const startTime = new Date(period.startTime);
  const attended = Boolean(period.attendanceTakenAt);
  const [deletePeriod] = useDeletePeriodMutation();
  const [resetAttendance] = useResetAttendanceMutation();

  const handleCheck = () => {
    if (new Date() < startTime) {
      const confirmed = confirm("這個時段還沒開始，確定要點名嗎？");
      if (!confirmed) {
        return;
      }
    }
    router.push(`/lessons/${period.lessonId}/periods/${period.id}/check`);
  };

  const handleDelete = async () => {
    setMenuOpen(false);
    const confirmed = confirm("確定要刪除這個時段嗎？");
    if (!confirmed) return;
    try {
      await deletePeriod({ id: period.lessonId, periodId: period.id }).unwrap();
    } catch (error) {
      const code = (error as { data?: { code?: string } })?.data?.code;
      toast.error(
        code === "PERIOD_HAS_ATTENDANCE"
          ? "這堂已經有人簽到，先完成點名再重置，才能刪除"
          : "刪除失敗，請再試一次"
      );
    }
  };

  const handleViewAttendance = () => {
    setMenuOpen(false);
    if (onViewRecord) {
      onViewRecord(period.id);
      return;
    }
    router.push(
      `/lessons/${period.lessonId}/periods/${period.id}/check-success`
    );
  };

  const handleReset = () => {
    const confirmed = confirm("確定要重置這個時段的點名嗎？");
    if (confirmed) {
      resetAttendance({ id: period.lessonId, periodId: period.id });
      toast.success("已重置點名紀錄");
    }
    setMenuOpen(false);
  };

  const handleEditTime = () => {
    setMenuOpen(false);
    setEditTimeOpen(true);
  };

  const handleUpdate = () => {
    router.push(`/lessons/${period.lessonId}/periods/${period.id}/check-edit`);
  };

  const menuButton = (className = "") => (
    <Button
      variant="ghost"
      size="iconSm"
      aria-label="時段操作"
      className={`text-neutral-500 ${className}`}
      onClick={(e) => {
        e.stopPropagation();
        setMenuOpen(!menuOpen);
      }}
      ref={buttonRef}
    >
      <EllipsisVertical className="size-4" />
    </Button>
  );

  const overlays = (
    <>
      <Menu
        open={menuOpen}
        anchorEl={buttonRef.current}
        onClose={() => setMenuOpen(false)}
      >
        <div className="flex flex-col gap-1 p-1.5">
          {/* 整列點下去就是點名紀錄；選單裡也放一個，不知道列可以點的人才找得到。 */}
          {attended && (
            <button className={MENU_ITEM} onClick={handleViewAttendance}>
              <ClipboardList className="w-4 h-4" />
              看點名紀錄
            </button>
          )}
          {/* Re-dating stays available after 點名: moving a period keeps its
              records (see the PATCH route), and the mis-dated ones are exactly
              the periods that need moving. */}
          <button className={MENU_ITEM} onClick={handleEditTime}>
            <CalendarCog className="w-4 h-4" />
            改日期／時間
          </button>
          {!attended && (
            <button className={MENU_ITEM} onClick={handleDelete}>
              <Trash className="w-4 h-4" />
              刪除
            </button>
          )}
          {attended && (
            <>
              <button className={MENU_ITEM} onClick={handleUpdate}>
                <PencilLine className="w-4 h-4" />
                修改點名
              </button>
              <button className={MENU_ITEM} onClick={handleReset}>
                <Eraser className="w-4 h-4" />
                重置點名
              </button>
            </>
          )}
        </div>
      </Menu>

      {editTimeOpen && (
        <EditPeriodTimeForm
          period={period}
          open={editTimeOpen}
          onClose={() => setEditTimeOpen(false)}
        />
      )}
    </>
  );

  return { menuOpen, handleCheck, handleViewAttendance, menuButton, overlays };
};

const DensePeriodRow = ({
  period,
  usual,
  attended: attendedCount,
  canCheck,
  active = false,
  onViewRecord,
  revenue,
}: {
  period: Period;
  usual: UsualSchedule | null;
  attended: number | undefined;
  canCheck: boolean;
  active?: boolean;
  onViewRecord?: (periodId: number) => void;
  /** undefined = 不顯示收入欄（窄的時段欄）；null = 這堂還沒有收入。 */
  revenue?: number | null;
}) => {
  const wide = revenue !== undefined;
  const { menuOpen, handleCheck, handleViewAttendance, menuButton, overlays } =
    usePeriodActions(period, onViewRecord);
  const startTime = new Date(period.startTime);
  const attended = Boolean(period.attendanceTakenAt);
  const today = isToday(startTime);
  const isDue = startTime.getTime() <= endOfDay(new Date()).getTime();
  const overdue = !attended && isDue;
  const onRowClick = attended ? handleViewAttendance : canCheck ? handleCheck : undefined;

  return (
    <li
      className={`group flex items-center gap-2.5 px-1.5 ${wide ? "h-12 border-b border-line" : "h-11 rounded-lg"} ${
        active ? "bg-primary-50" : today && !attended ? "bg-warning-50" : ""
      } ${onRowClick ? "cursor-pointer hover:bg-neutral-50" : ""}`}
      onClick={onRowClick}
    >
      <span
        aria-hidden="true"
        className={`size-2.5 shrink-0 rounded-full ${
          attended
            ? "bg-primary-700"
            : overdue
              ? "border-2 border-warning-500"
              : "border-[1.5px] border-neutral-300"
        }`}
      />
      <span className="shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums text-neutral-900">
        {format(startTime, "M/d")}（{WEEKDAYS[startTime.getDay()]}）
      </span>
      {/* 平常的時間寫在課名下；這裡只標跟平常不一樣的。 */}
      <span className={`flex min-w-0 items-center ${wide ? "w-36" : "flex-1"}`}>
        <DeviationTag period={period} usual={usual} />
      </span>
      {attended ? (
        <span className={`tabular-nums text-neutral-600 ${wide ? "w-20 text-sm" : "text-[13px]"}`}>{attendedCount ?? 0} 人</span>
      ) : (canCheck || today) && isDue ? (
        // 今天的是「點名」、過期的是「補點名」——兩顆長得一樣就容易點到錯的日期。
        <Button
          size="sm"
          variant={today ? "primary" : "text"}
          className="h-8 px-2.5"
          onClick={(e) => {
            e.stopPropagation();
            handleCheck();
          }}
        >
          {today ? "點名" : "補點名"}
        </Button>
      ) : overdue ? (
        <span className="text-[13px] font-semibold text-warning-900">還沒點名</span>
      ) : canCheck ? (
        <span className="text-[13px] text-neutral-600">下一堂</span>
      ) : (
        <span className="text-[13px] text-neutral-400">未來</span>
      )}
      {wide && (
        <span className="ml-auto w-24 text-right text-sm tabular-nums text-ink">
          {attended && revenue != null ? `$${formatMoney(revenue)}` : <span className="text-ink-3">—</span>}
        </span>
      )}
      <ChevronRight
        aria-hidden="true"
        className={`size-4 shrink-0 ${attended ? "text-ink-3" : "invisible"} ${wide ? "" : "ml-auto"}`}
      />
      {menuButton(
        `size-8 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 ${menuOpen ? "opacity-100" : ""}`
      )}
      {/* The menu and the time dialog render in portals, whose React events
          still bubble here — keep them from triggering the row click. */}
      <span className="contents" onClick={(e) => e.stopPropagation()}>
        {overlays}
      </span>
    </li>
  );
};

/**
 * The one period that can be checked right now. Overdue or today → the loud 點名;
 * a future one is just "下一堂", still checkable early. 有人登記「預計會來」就寫幾個人。
 */
const FocusPeriodCard = ({
  period,
  number,
  usual,
}: {
  period: Period;
  number: number;
  usual: UsualSchedule | null;
}) => {
  const { handleCheck, menuButton, overlays } = usePeriodActions(period);
  // 只查這一堂（一個請求），不是每列都查。
  const { data: bookings } = useGetPeriodBookingsQuery({ id: period.lessonId, periodId: period.id });
  const bookedCount = bookings?.bookings.length ?? 0;
  const startTime = new Date(period.startTime);
  const today = isToday(startTime);
  const isDue = startTime.getTime() <= endOfDay(new Date()).getTime();
  const days = differenceInCalendarDays(startTime, new Date());
  const label = today
    ? "今天"
    : isDue
      ? `還沒點名 · ${-days} 天前`
      : `下一堂 · ${days === 1 ? "明天" : `${days} 天後`}`;

  return (
    <li
      aria-label={isDue ? "還沒點名" : "下一堂"}
      className={`-mx-3 my-1 flex list-none items-center gap-2.5 rounded-xl py-3 pr-1.5 pl-3 ${
        isDue && !today ? "bg-warning-100" : "bg-primary-50"
      }`}
    >
      {/* 今天要上的在跳舞、忘記點的嚇一跳、還沒到的站著等。 */}
      <KiwiMascot pose={today ? "dance" : isDue ? "surprised" : "stand"} className="w-11 shrink-0" />
      <div className="min-w-0 flex-1">
        <p
          className={`text-xs font-bold ${
            today ? "text-accent-900" : isDue ? "text-warning-950" : "text-primary-900"
          }`}
        >
          {label} · 第 {number} 堂
        </p>
        <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[17px] font-bold tabular-nums text-neutral-900">
          <span className="truncate">{dateLabel(startTime)}</span>
          {today && <span className="text-sm font-medium text-neutral-700">{format(startTime, "HH:mm")}</span>}
          <DeviationTag period={period} usual={usual} />
        </p>
        {bookedCount > 0 && <p className="mt-0.5 text-[13px] text-ink-2">預計會來 {bookedCount} 人</p>}
      </div>
      <Button variant={isDue ? "primary" : "secondary"} onClick={handleCheck}>
        點名
      </Button>
      {menuButton()}
      {overlays}
    </li>
  );
};

/**
 * Phone: one line per period — 日期（週）、異動標籤、人數、收入、›。已點名的整列點下去看紀錄；
 * 過期還沒點的給「補點名」，還沒到的寫幾天後。
 */
const PeriodRow = ({
  period,
  number,
  usual,
  attended: attendedCount,
  revenue,
}: {
  period: Period;
  number: number;
  usual: UsualSchedule | null;
  attended?: number;
  revenue?: number;
}) => {
  const { handleCheck, handleViewAttendance, menuButton, overlays } = usePeriodActions(period);
  const startTime = new Date(period.startTime);
  const attended = Boolean(period.attendanceTakenAt);
  const overdue = !attended && startTime.getTime() <= endOfDay(new Date()).getTime();
  const today = isToday(startTime);
  const days = differenceInCalendarDays(startTime, new Date());

  return (
    <li
      data-period-number={number}
      className={`-mx-2 flex min-h-13 items-center gap-2.5 rounded-lg border-b border-line pl-2 last:border-b-0 ${
        attended ? "cursor-pointer hover:bg-primary-50" : ""
      }`}
      onClick={attended ? handleViewAttendance : undefined}
    >
      <span
        className={`flex min-w-0 flex-1 items-center gap-1.5 text-[15px] font-semibold tabular-nums ${
          attended ? "text-neutral-900" : "text-neutral-600"
        }`}
      >
        <span className="shrink-0">{dateLabel(startTime)}</span>
        <DeviationTag period={period} usual={usual} />
      </span>
      {attended ? (
        <span className="flex shrink-0 items-center gap-3 text-sm tabular-nums">
          <span className="text-neutral-700">{attendedCount ?? 0} 人</span>
          <span className="min-w-14 text-right font-semibold text-neutral-900">
            {revenue !== undefined ? `$${formatMoney(revenue)}` : ""}
          </span>
          <ChevronRight aria-hidden="true" className="size-4 text-ink-3" />
        </span>
      ) : overdue ? (
        // 醒目的那張卡只有一張；其他已經到了卻沒點名的時段也要有入口，不然只能從今天頁繞。
        <Button variant={today ? "primary" : "text"} size="sm" onClick={handleCheck}>
          {today ? "點名" : "補點名"}
        </Button>
      ) : (
        <span className="shrink-0 text-[13px] text-neutral-600">
          {days <= 0 ? "今天" : days === 1 ? "明天" : `${days} 天後`}
        </span>
      )}
      {/* Every row keeps its menu: any period can be mis-dated, including ones
          already checked — that is the Bailamore case. */}
      {menuButton("text-ink-3")}
      <span className="contents" onClick={(e) => e.stopPropagation()}>
        {overlays}
      </span>
    </li>
  );
};

export default PeriodSection;
