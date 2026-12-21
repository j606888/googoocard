"use client";

import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { WEEKDAYS_SHORT, buildMonthGrid, formatDayLabel } from "./calendarUtils";

/** 日曆格子裡的一條。`amount` 空著＝排好了還沒點名。 */
export interface DayEntry {
  key: string;
  label: string;
  amount: string | null;
  className?: string;
  style?: CSSProperties;
}

/**
 * 大月曆（像 Google 日曆）：每天一格、一件事一條。電腦寫名稱＋金額，
 * 手機格子窄只寫金額，名稱點進去看。有東西的那天整格可以點。
 */
const MonthGrid = ({
  month,
  today,
  entries,
  onOpen,
  footer,
}: {
  month: string;
  today: string;
  entries: Map<string, DayEntry[]>;
  onOpen: (date: string) => void;
  footer?: ReactNode;
}) => {
  const cells = buildMonthGrid(month);
  const trailing = (7 - (cells.length % 7)) % 7;
  const cellClass =
    "flex min-h-20 min-w-0 flex-col items-stretch gap-0.5 border-b border-r border-line px-0.5 py-1 lg:min-h-[124px] lg:gap-[3px] lg:p-1";

  return (
    <section aria-label="月曆">
      <div className="-mx-3 grid grid-cols-7 border-l border-t border-line lg:mx-0">
        {WEEKDAYS_SHORT.map((w) => (
          <div key={w} className="border-b border-r border-line py-1.5 text-center text-[13px] text-ink-3">
            {w}
          </div>
        ))}
        {cells.map(({ date, day }, i) => {
          if (!date) return <div key={`blank-${i}`} className={cn(cellClass, "bg-surface")} />;
          const rows = entries.get(date) ?? [];
          const isToday = date === today;
          const body = (
            <>
              <span
                className={cn(
                  "grid size-6 place-items-center self-center rounded-full text-[13px] tabular-nums lg:self-start lg:text-sm",
                  rows.length > 0 ? "font-semibold text-ink" : "text-ink-3",
                  isToday && "bg-primary-900 font-semibold text-white"
                )}
              >
                {day}
              </span>
              {rows.map((row) =>
                row.amount === null ? (
                  <span
                    key={row.key}
                    className="mx-auto my-0.5 size-1.5 rounded-full border border-ink-3 lg:mx-0 lg:my-0 lg:size-auto lg:truncate lg:rounded-md lg:border-line lg:px-1.5 lg:text-[13px] lg:leading-[22px] lg:text-ink-3"
                  >
                    <span className="sr-only lg:not-sr-only">{row.label}</span>
                  </span>
                ) : (
                  <span
                    key={row.key}
                    style={row.style}
                    className={cn(
                      "flex items-baseline justify-center gap-1 rounded text-[11.5px] leading-[18px] tracking-tight lg:justify-between lg:rounded-md lg:px-1.5 lg:text-[13px] lg:leading-[22px]",
                      row.className
                    )}
                  >
                    <span className="hidden truncate lg:block">{row.label}</span>
                    <span className="font-semibold tabular-nums">{row.amount}</span>
                  </span>
                )
              )}
            </>
          );
          return rows.length > 0 ? (
            <button
              key={date}
              type="button"
              onClick={() => onOpen(date)}
              aria-label={`${formatDayLabel(date)}${isToday ? " 今天" : ""}：${rows
                .map((r) => `${r.label} ${r.amount === null ? "還沒點名" : `$${r.amount}`}`)
                .join("、")}`}
              className={cn(
                cellClass,
                "cursor-pointer text-left outline-none hover:bg-primary-50 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-primary-300"
              )}
            >
              {body}
            </button>
          ) : (
            <div key={date} className={cellClass}>
              {body}
            </div>
          );
        })}
        {Array.from({ length: trailing }, (_, i) => (
          <div key={`end-${i}`} className={cn(cellClass, "bg-surface")} />
        ))}
      </div>
      {footer}
    </section>
  );
};

export default MonthGrid;
