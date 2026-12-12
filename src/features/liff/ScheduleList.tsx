"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { EventLink, LocationName, MineTag, RowTitle, lessonDetail, type StyleMap } from "./ScheduleRowParts";
import { monthLabel, weekdayOf } from "./scheduleDates";
import type { ScheduleDay } from "./scheduleRows";

/**
 * 課表的「清單」：一天一段、往下一直列，過去的日子先收起來。點有課的那天展開程度和老師。
 */
export default function ScheduleList({
  months,
  days,
  todayKey,
  styles,
  locationNames,
  posterMonths,
  onViewPoster,
}: {
  months: string[];
  days: ScheduleDay[];
  todayKey: string;
  styles: StyleMap;
  /** Empty when the classroom has a single 分部 — then it isn't worth a line. */
  locationNames: Map<number, string>;
  posterMonths: string[];
  onViewPoster: (month: string) => void;
}) {
  const [showPast, setShowPast] = useState(false);
  const pastCount = days.filter((d) => d.past).length;
  const thisYear = todayKey.slice(0, 4);

  return (
    <div className="flex flex-col">
      {months.map((month, i) => {
        const shown = days.filter((d) => d.key.startsWith(month) && (showPast || !d.past));
        return (
          <section key={month} aria-labelledby={`schedule-${month}`} className="px-5 pb-3">
            <div className="flex min-h-12 items-center gap-4">
              <h2 id={`schedule-${month}`} className="mr-auto text-lg font-semibold text-ink">
                {month.startsWith(thisYear) ? `${Number(month.slice(5))} 月` : monthLabel(month)}
              </h2>
              {i === 0 && pastCount > 0 && (
                <button
                  type="button"
                  aria-expanded={showPast}
                  onClick={() => setShowPast(!showPast)}
                  className="min-h-11 cursor-pointer text-sm text-primary-800"
                >
                  {showPast ? "收起過去的" : `看過去的 ${pastCount} 天`}
                </button>
              )}
              {posterMonths.includes(month) && (
                <button
                  type="button"
                  onClick={() => onViewPoster(month)}
                  className="min-h-11 cursor-pointer text-sm text-primary-800"
                >
                  看海報
                </button>
              )}
            </div>
            {shown.length === 0 ? (
              <p className="border-t border-line py-4 text-[15px] text-ink-3">
                {i === 0 && pastCount > 0 ? "這個月接下來沒有課" : "還沒有排課"}
              </p>
            ) : (
              <ul>
                {shown.map((day) => (
                  <DayEntry key={day.key} day={day} isToday={day.key === todayKey} styles={styles} locationNames={locationNames} />
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** 「23–24」, or 「30–1/2」 across months. */
const dayNumber = ({ key, endKey }: ScheduleDay) => {
  const start = String(Number(key.slice(8)));
  if (!endKey) return start;
  const end = Number(endKey.slice(8));
  return endKey.slice(0, 7) === key.slice(0, 7) ? `${start}–${end}` : `${start}–${Number(endKey.slice(5, 7))}/${end}`;
};

function DayEntry({
  day,
  isToday,
  styles,
  locationNames,
}: {
  day: ScheduleDay;
  isToday: boolean;
  styles: StyleMap;
  locationNames: Map<number, string>;
}) {
  const [open, setOpen] = useState(false);
  const expandable = day.rows.some((r) => r.kind === "lesson");
  const links = day.rows.filter((r) => r.event?.url);
  const weekday = day.endKey ? `週${weekdayOf(day.key)}–${weekdayOf(day.endKey)}` : `週${weekdayOf(day.key)}`;

  const content = (
    <>
      <span className="flex w-16 shrink-0 flex-col whitespace-nowrap">
        <span className={cn("text-xl font-semibold leading-[26px] tabular-nums", isToday ? "text-primary-800" : "text-ink")}>
          {dayNumber(day)}
        </span>
        <span className={cn("text-[13px] leading-[18px]", isToday ? "font-semibold text-primary-800" : "text-ink-3")}>
          {isToday ? "今天" : weekday}
        </span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        {day.rows.map((row) => {
          const locationId = row.period?.location?.id ?? row.event?.locationId ?? null;
          const location = locationId ? locationNames.get(locationId) : null;
          const detail = open ? lessonDetail(row, styles) : "";
          return (
            <span key={row.key} className="flex gap-2.5">
              <span className="w-[94px] shrink-0 text-sm leading-[26px] tabular-nums text-ink-3">
                {day.endKey && !row.event?.startTime ? "全天" : row.time}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-start gap-2 text-[15px] leading-[26px]">
                  <RowTitle row={row} styles={styles} />
                  {row.mine && <span className="pt-[3px]"><MineTag /></span>}
                </span>
                {(detail || location) && (
                  <span className="flex flex-wrap gap-x-2 text-[13px] leading-5 text-ink-3">
                    {detail && <span>{detail}</span>}
                    {location && <LocationName name={location} />}
                  </span>
                )}
                {row.event?.note && (
                  <span className="whitespace-pre-line text-[13px] leading-5 text-ink-3">{row.event.note}</span>
                )}
              </span>
            </span>
          );
        })}
      </span>
    </>
  );
  const rowClass = cn("flex w-full gap-2 py-[11px] text-left", day.past && "opacity-70");

  return (
    <li className="border-t border-line">
      {expandable ? (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={cn(rowClass, "cursor-pointer")}>
          {content}
        </button>
      ) : (
        <div className={rowClass}>{content}</div>
      )}
      {links.map((r) => (
        <div key={r.key} className="-mt-2 pl-[176px]">
          <EventLink url={r.event!.url!} />
        </div>
      ))}
    </li>
  );
}
