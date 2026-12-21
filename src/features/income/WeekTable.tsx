"use client";

import { useState } from "react";
import Link from "next/link";
import DanceStyleDot from "@/components/DanceStyleDot";
import SegmentedTabs from "@/components/SegmentedTabs";
import { formatMoney } from "@/lib/money";
import { monthWeeks, sumBy, weekRows, type TableDimension } from "./incomeInsights";
import type { IncomeLesson } from "./types";

const DIMENSIONS = [
  { value: "lesson", label: "依課程" },
  { value: "split", label: "依分潤" },
  { value: "weekday", label: "依星期" },
] as const;

/** 格子底色：金額越高越綠，一眼看出哪一列、哪一週賺得多。 */
const heat = (value: number, max: number) =>
  value > 0 ? { backgroundColor: `rgba(85, 189, 149, ${0.08 + 0.32 * (value / max)})` } : undefined;

/**
 * 總表：一欄一週（週日起算，跟月曆同一排），列可以切成依課程／依分潤／依星期。
 * 那週沒上課的格子是「–」。週多的時候手機可以左右滑，第一欄固定在左邊。
 */
const WeekTable = ({ month, lessons }: { month: string; lessons: IncomeLesson[] }) => {
  const [dimension, setDimension] = useState<TableDimension>("lesson");
  const weeks = monthWeeks(month);
  const rows = weekRows(lessons, weeks, dimension);
  const max = Math.max(1, ...rows.flatMap((row) => row.cells.map((cell) => cell ?? 0)));
  const unsplit = lessons.filter((l) => !l.split).length;

  const th = "px-2 py-2 text-right text-xs font-medium tabular-nums text-ink-3 whitespace-nowrap";
  const td = "px-2 py-2.5 text-right text-[14px] tabular-nums whitespace-nowrap";
  const sticky = "sticky left-0 z-10 bg-white";

  return (
    <section aria-label="每週總表">
      <SegmentedTabs ariaLabel="總表怎麼分" options={DIMENSIONS} value={dimension} onChange={setDimension} />
      {rows.length === 0 ? (
        <p className="py-6 text-[15px] text-ink-3">
          {dimension === "split" && lessons.length > 0 ? "這個月的課都還沒設分潤。" : "這個月還沒有課程收入。"}
        </p>
      ) : (
        <div className="-mx-5 mt-3 overflow-x-auto px-5 lg:mx-0 lg:px-0">
          <table className="w-full min-w-[560px] border-separate border-spacing-x-0 border-spacing-y-1">
            <thead>
              <tr>
                <td className={sticky} />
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
              {rows.map((row) => (
                <tr key={row.key}>
                  <th scope="row" className={`${sticky} max-w-[220px] py-2.5 pr-3 text-left text-[15px] font-normal text-ink`}>
                    {row.lesson ? (
                      <Link href={`/lessons/${row.lesson.lessonId}`} className="flex items-center gap-2 hover:underline">
                        <DanceStyleDot style={row.lesson.danceStyle} />
                        <span className="truncate">{row.label}</span>
                      </Link>
                    ) : (
                      <span className="block truncate">{row.label}</span>
                    )}
                  </th>
                  {row.cells.map((cell, i) => (
                    <td
                      key={weeks[i].start}
                      className={`${td} rounded-md ${cell === null ? "text-ink-3/50" : "text-ink"}`}
                      style={cell === null ? undefined : heat(cell, max)}
                    >
                      {cell === null ? "–" : `$${formatMoney(cell)}`}
                    </td>
                  ))}
                  <td className={`${td} pl-4 font-semibold text-ink`}>${formatMoney(row.total)}</td>
                </tr>
              ))}
            </tbody>
            {rows.length > 1 && (
              <tfoot>
                <tr>
                  <th scope="row" className={`${sticky} border-t border-line py-2.5 pr-3 text-left text-[13px] font-medium text-ink-2`}>
                    每週合計
                  </th>
                  {weeks.map((week, i) => {
                    const value = sumBy(rows, (row) => row.cells[i] ?? 0);
                    return (
                      <td key={week.start} className={`${td} border-t border-line text-ink-2`}>
                        {value > 0 ? `$${formatMoney(value)}` : "–"}
                      </td>
                    );
                  })}
                  <td className={`${td} border-t border-line pl-4 font-semibold text-ink`}>
                    ${formatMoney(sumBy(rows, (row) => row.total))}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {dimension === "split" && rows.length > 0 && unsplit > 0 && (
        <p className="mt-2 text-[13px] text-ink-3">有 {unsplit} 堂的課還沒設分潤，沒算進來。</p>
      )}
    </section>
  );
};

export default WeekTable;
