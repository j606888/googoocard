"use client";

import { useMemo, useState } from "react";
import {
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  startOfDay,
  eachDayOfInterval,
  addDays,
  addMonths,
  subMonths,
  format,
  isSameDay,
} from "date-fns";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useGetCalendarPeriodsQuery, CalendarPeriod } from "@/store/slices/lessons";
import { useGetScheduleEventsQuery, type ScheduleEvent } from "@/store/slices/scheduleEvents";
import { eventDateKeys, eventMatchesFilter, eventSortKey } from "@/lib/scheduleEvents";
import MonthPosterBar from "@/features/scheduleEvents/MonthPosterBar";
import ScheduleEventFormDrawer, {
  type ScheduleEventFormTarget,
} from "@/features/scheduleEvents/ScheduleEventFormDrawer";
import { danceStyleMeta } from "@/lib/danceStyleColors";
import FilterChip from "@/components/FilterChip";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import MonthGrid from "./MonthGrid";
import DaySessionList from "./DaySessionList";
import AddPeriodDrawer from "./AddPeriodDrawer";
import {
  filterByStyle,
  styleKeyOf,
  summarizeMonth,
  type StyleFilter,
} from "./calendarSummary";

const dayKey = (date: Date | string) => format(new Date(date), "yyyy-MM-dd");

/**
 * 月曆：2026-12 起嵌在課程頁的「月曆」看法裡（`LessonsList`），沒有自己的頁面和標題。
 * 還沒點名的課由課程頁上面那條提醒（`OverdueNotice`）負責，這裡不再重複。
 */
const CalendarView = () => {
  const [viewMonth, setViewMonth] = useState(() => startOfMonth(new Date()));
  const [selectedDay, setSelectedDay] = useState(() => startOfDay(new Date()));

  // Visible grid spans whole weeks, so leading/trailing days from adjacent
  // months are covered too.
  const gridStart = startOfWeek(startOfMonth(viewMonth), { weekStartsOn: 0 });
  const gridEnd = endOfWeek(endOfMonth(viewMonth), { weekStartsOn: 0 });
  const days = eachDayOfInterval({ start: gridStart, end: gridEnd });

  const from = gridStart.toISOString();
  const to = addDays(startOfDay(days[days.length - 1]), 1).toISOString();

  // currentData is undefined while a new range (e.g. another month) is being
  // fetched, so a fresh month shows skeletons instead of stale/empty sessions.
  const { currentData: periods, isFetching } = useGetCalendarPeriodsQuery({ from, to });
  const loading = periods === undefined && isFetching;
  // 課表事件 (體驗課／練習／Party／停課…) — never block the grid on them.
  const { currentData: events } = useGetScheduleEventsQuery({
    from: dayKey(gridStart),
    to: dayKey(days[days.length - 1]),
  });
  const [eventForm, setEventForm] = useState<ScheduleEventFormTarget | null>(null);
  const [addPeriodDay, setAddPeriodDay] = useState<Date | null>(null);

  const [styleFilter, setStyleFilter] = useState<StyleFilter>(null);

  // Filter chips come from the styles actually on the grid — styles are
  // classroom data, never a hardcoded list.
  const styleOptions = useMemo(() => {
    const seen = new Map<string, { key: Exclude<StyleFilter, null>; period: CalendarPeriod }>();
    (periods ?? []).forEach((p) => {
      const key = styleKeyOf(p);
      if (!seen.has(String(key))) seen.set(String(key), { key, period: p });
    });
    return [...seen.values()].map(({ key, period }) => ({
      key,
      meta: danceStyleMeta(period.danceStyle),
    }));
  }, [periods]);

  // A filter for a style that isn't on this month's grid would hide everything.
  const activeFilter = styleOptions.some((o) => o.key === styleFilter) ? styleFilter : null;
  const visiblePeriods = useMemo(
    () => filterByStyle(periods ?? [], activeFilter),
    [periods, activeFilter]
  );

  // Group sessions by their local calendar day.
  const periodsByDay = useMemo(() => {
    const map = new Map<string, CalendarPeriod[]>();
    visiblePeriods.forEach((p) => {
      const key = dayKey(p.startTime);
      const list = map.get(key);
      if (list) list.push(p);
      else map.set(key, [p]);
    });
    return map;
  }, [visiblePeriods]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, ScheduleEvent[]>();
    const styleId = typeof activeFilter === "number" ? activeFilter : null;
    for (const e of events ?? []) {
      if (!eventMatchesFilter(e, { danceStyleId: styleId })) continue;
      for (const key of eventDateKeys(e)) map.set(key, [...(map.get(key) ?? []), e]);
    }
    for (const list of map.values()) list.sort((a, b) => eventSortKey(a).localeCompare(eventSortKey(b)));
    return map;
  }, [events, activeFilter]);

  const summary = useMemo(
    () => summarizeMonth(visiblePeriods, viewMonth, new Date()),
    [visiblePeriods, viewMonth]
  );

  const selectedPeriods = periodsByDay.get(dayKey(selectedDay)) ?? [];
  const selectedEvents = eventsByDay.get(dayKey(selectedDay)) ?? [];

  const goToMonth = (next: Date) => {
    setViewMonth(startOfMonth(next));
  };

  const goToday = () => {
    setViewMonth(startOfMonth(new Date()));
    setSelectedDay(startOfDay(new Date()));
  };

  const selectDay = (day: Date) => setSelectedDay(startOfDay(day));

  const viewingToday =
    isSameDay(selectedDay, new Date()) &&
    startOfMonth(new Date()).getTime() === viewMonth.getTime();

  const summaryLine = [
    `本月 ${summary.total} 堂`,
    `已點名 ${summary.taken} 堂`,
    summary.attendees > 0 && `出席 ${summary.attendees} 人次`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="flex w-full flex-col">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        {/* 這個月一眼看完：一行字，不放統計格。 */}
        {loading ? (
          <div className="flex h-5 items-center">
            <Skeleton className="h-3 w-44" />
          </div>
        ) : (
          <p className="min-h-5 text-[13px] tabular-nums text-ink-3">{summaryLine}</p>
        )}
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => goToMonth(subMonths(viewMonth, 1))}
            aria-label="上個月"
          >
            <ChevronLeft className="size-5" />
          </Button>
          <span className="min-w-28 text-center text-[15px] font-semibold tabular-nums text-ink">
            {format(viewMonth, "yyyy 年 M 月")}
          </span>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => goToMonth(addMonths(viewMonth, 1))}
            aria-label="下個月"
          >
            <ChevronRight className="size-5" />
          </Button>
          <Button variant="text" size="sm" onClick={goToday} disabled={viewingToday} className="ml-1">
            今天
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setEventForm({ mode: "new", date: dayKey(selectedDay) })}
            className="ml-1 hidden lg:inline-flex"
          >
            <Plus className="size-4" aria-hidden />
            課表事件
          </Button>
        </div>
      </header>

      <div className="mb-4 lg:max-w-[560px]">
        <MonthPosterBar month={format(viewMonth, "yyyy-MM")} />
      </div>

      {!loading && styleOptions.length > 1 && (
        <div className="-mx-5 mb-4 flex gap-1.5 overflow-x-auto px-5 lg:mx-0 lg:flex-wrap lg:px-0" role="group" aria-label="舞種篩選">
          <FilterChip active={activeFilter === null} onClick={() => setStyleFilter(null)}>
            全部
          </FilterChip>
          {styleOptions.map(({ key, meta }) => (
            <FilterChip key={key} active={activeFilter === key} onClick={() => setStyleFilter(key)}>
              <span aria-hidden="true" className="h-2 w-2 rounded-full" style={meta.fill} />
              {meta.label}
            </FilterChip>
          ))}
        </div>
      )}

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-x-16">
        <MonthGrid
          days={days}
          viewMonth={viewMonth}
          selectedDay={selectedDay}
          periodsByDay={periodsByDay}
          eventsByDay={eventsByDay}
          onSelectDay={selectDay}
          loading={loading}
        />

        <div aria-hidden className="-mx-5 my-7 h-2 bg-band lg:hidden" />

        <div className="flex flex-col lg:sticky lg:top-6">
          <DaySessionList
            day={selectedDay}
            periods={selectedPeriods}
            events={selectedEvents}
            loading={loading}
            onAddEvent={() => setEventForm({ mode: "new", date: dayKey(selectedDay) })}
            onAddPeriod={() => setAddPeriodDay(selectedDay)}
            onEditEvent={(event) => setEventForm({ mode: "edit", event })}
          />
        </div>
      </div>

      <ScheduleEventFormDrawer target={eventForm} onClose={() => setEventForm(null)} />
      {addPeriodDay && (
        <AddPeriodDrawer key={dayKey(addPeriodDay)} day={addPeriodDay} onClose={() => setAddPeriodDay(null)} />
      )}
    </div>
  );
};

export default CalendarView;
