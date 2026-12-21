"use client";

import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { WEEKDAYS_SHORT, buildMonthGrid, formatDayLabel } from "./calendarUtils";

/** 日曆格子裡的一條。`amount` 空著＝還沒有金額，`status` 說為什麼（還沒點名、未設分潤）。 */
export interface DayEntry {
  key: string;
  label: string;
  amount: string | null;
  status?: string;
  /** 分部的顏色；空心的外框也從這裡來。 */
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
                    className="mx-auto my-0.5 size-1.5 rounded-full border border-ink-3 lg:mx-0 lg:my-0 lg:size-auto lg:truncate lg:rounded-md lg:border-line lg:bg-white lg:px-1.5 lg:text-[13px] lg:leading-[22px] lg:text-ink-3"
                  >
                    <span className="sr-only lg:not-sr-only">{row.label}</span>
                  </span>
                ) : (
                  <span
                    key={row.key}
                    style={row.style}
                    className="flex items-baseline justify-center gap-1 rounded border border-transparent text-[11.5px] leading-4 tracking-tight lg:justify-between lg:rounded-md lg:px-1.5 lg:text-[13px] lg:leading-[22px]"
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
                .map((r) => `${r.label} ${r.amount === null ? (r.status ?? "") : `$${r.amount}`}`)
                .join("、")}`}
              className={cn(
                cellClass,
                // 滑過去畫一圈深色框、底色不變——格子裡的顏色是分部，不能被蓋掉。
                "cursor-pointer text-left outline-none hover:ring-2 hover:ring-inset hover:ring-ink/45 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-primary-300"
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
