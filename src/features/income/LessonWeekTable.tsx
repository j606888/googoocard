"use client";

import Link from "next/link";
import DanceStyleDot from "@/components/DanceStyleDot";
import { formatMoney } from "@/lib/money";
import { lessonWeekGrid, monthWeeks } from "./incomeInsights";
import type { LessonMonthRevenue } from "./types";

/** 格子底色：金額越高越綠，一眼看出哪堂課、哪一週賺得多。 */
const heat = (value: number, max: number) =>
  value > 0 ? { backgroundColor: `rgba(85, 189, 149, ${0.08 + 0.32 * (value / max)})` } : undefined;

/**
 * 課程收入・每堂課每週：一列一堂課、一欄一週（週日起算，跟月曆同一排），
 * 最後一欄是本月合計、最後一列是每週合計。那週沒點名的格子是「–」。
 * 週多的時候手機可以左右滑，課名固定在左邊。
 */
const LessonWeekTable = ({ month, lessons }: { month: string; lessons: LessonMonthRevenue[] }) => {
  const weeks = monthWeeks(month);
  const rows = lessonWeekGrid(lessons, weeks);
  const max = Math.max(1, ...rows.flatMap((row) => row.cells.map((cell) => cell ?? 0)));
  const weekTotals = weeks.map((_, i) => rows.reduce((sum, row) => sum + (row.cells[i] ?? 0), 0));
  const total = lessons.reduce((sum, lesson) => sum + lesson.revenue, 0);

  const th = "px-2 py-2 text-right text-xs font-medium tabular-nums text-ink-3 whitespace-nowrap";
  const td = "px-2 py-2.5 text-right text-[14px] tabular-nums whitespace-nowrap";
  const sticky = "sticky left-0 z-10 bg-white";

  return (
    <section aria-labelledby="income-by-lesson" className="lg:mb-9">
      <h2 id="income-by-lesson" className="text-[17px] font-semibold text-ink">
        課程收入 · 每堂課每週
      </h2>
      <div className="-mx-5 mt-2 overflow-x-auto px-5 lg:mx-0 lg:px-0">
        <table className="w-full min-w-[560px] border-separate border-spacing-x-0 border-spacing-y-1">
          <thead>
            <tr>
              <th scope="col" className={`${sticky} py-2 pr-3 text-left text-xs font-medium text-ink-3`}>
                課程
              </th>
              {weeks.map((week) => (
                <th key={week.start} scope="col" className={th}>
                  {week.label}
                </th>
              ))}
              <th scope="col" className={`${th} pl-4 text-ink-2`}>
                合計
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ lesson, cells }) => (
              <tr key={lesson.lessonId}>
                <th scope="row" className={`${sticky} max-w-[220px] py-2.5 pr-3 text-left font-normal`}>
                  <Link
                    href={`/lessons/${lesson.lessonId}`}
                    className="flex items-center gap-2 text-[15px] text-ink hover:underline"
                  >
                    <DanceStyleDot style={lesson.danceStyle} />
                    <span className="truncate">{lesson.lessonName}</span>
                  </Link>
                </th>
                {cells.map((cell, i) => (
                  <td
                    key={weeks[i].start}
                    className={`${td} rounded-md ${cell === null ? "text-ink-3/50" : "text-ink"}`}
                    style={cell === null ? undefined : heat(cell, max)}
                  >
                    {cell === null ? "–" : `$${formatMoney(cell)}`}
                  </td>
                ))}
                <td className={`${td} pl-4 font-semibold text-ink`}>${formatMoney(lesson.revenue)}</td>
              </tr>
            ))}
          </tbody>
          {rows.length > 1 && (
            <tfoot>
              <tr>
                <th scope="row" className={`${sticky} border-t border-line py-2.5 pr-3 text-left text-[13px] font-medium text-ink-2`}>
                  每週合計
                </th>
                {weekTotals.map((value, i) => (
                  <td key={weeks[i].start} className={`${td} border-t border-line text-ink-2`}>
                    {value > 0 ? `$${formatMoney(value)}` : "–"}
                  </td>
                ))}
                <td className={`${td} border-t border-line pl-4 font-semibold text-ink`}>${formatMoney(total)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </section>
  );
};

export default LessonWeekTable;
