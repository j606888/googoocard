"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { downloadCsv } from "./downloadCsv";
import SegmentedTabs from "@/components/SegmentedTabs";
import { formatMoney } from "@/lib/money";
import { byLocation, lessonsToCsv, monthWeeks, sumBy, weekRows, type TableDimension, type WeekRow } from "./incomeInsights";
import LocationDot from "./LocationDot";
import type { IncomeLesson } from "./types";
import { useLocationTones } from "./useLocationTones";

const DIMENSIONS = [
  { value: "lesson", label: "依課程" },
  { value: "split", label: "依分潤" },
  { value: "weekday", label: "依星期" },
] as const;

const money = (value: number) => (value > 0 ? `$${formatMoney(value)}` : "–");

/**
 * 總表：一欄一週（週日起算，跟月曆同一排）。先分分部（各有小計），裡面再依課程／分潤／星期。
 * 每格四邊的間隔一樣大，那週沒上課的是淺灰底的「–」。手機可以左右滑，第一欄固定在左邊。
 */
const WeekTable = ({ month, lessons }: { month: string; lessons: IncomeLesson[] }) => {
  const [dimension, setDimension] = useState<TableDimension>("lesson");
  const tones = useLocationTones();
  const weeks = monthWeeks(month);
  const groups = byLocation(lessons, tones.order)
    .map((group) => ({ ...group, rows: weekRows(group.items, weeks, dimension) }))
    .filter((group) => group.rows.length > 0);
  const allRows = groups.flatMap((group) => group.rows);
  const max = Math.max(1, ...allRows.flatMap((row) => row.cells.map((cell) => cell ?? 0)));
  const unsplit = new Set(lessons.filter((l) => !l.split).map((l) => l.lessonId)).size;

  const cell = "h-11 px-2.5 text-right text-[14px] tabular-nums whitespace-nowrap";
  // 格子之間有縫，往右滑的時候用白色陰影把固定欄右邊那條縫蓋住。
  const sticky = "sticky left-0 z-10 bg-white shadow-[4px_0_0_white]";
  const sums = (rows: WeekRow[]) => weeks.map((_, i) => sumBy(rows, (row) => row.cells[i] ?? 0));

  return (
    <section aria-label="每週總表">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedTabs ariaLabel="總表怎麼分" options={DIMENSIONS} value={dimension} onChange={setDimension} />
        {lessons.length > 0 && (
          <Button
            data-in-app="hide"
            data-in-app-ok=""
            variant="text"
            size="sm"
            onClick={() => downloadCsv(`堂數收入-${month}.csv`, lessonsToCsv(lessons))}
            className="-mr-2 gap-1"
          >
            <Download className="size-4" />
            匯出 CSV
          </Button>
        )}
      </div>
      {groups.length === 0 ? (
        <p className="py-6 text-[15px] text-ink-3">
          {dimension === "split" && lessons.length > 0 ? "這個月的課都還沒設分潤。" : "這個月還沒有課程收入。"}
        </p>
      ) : (
        <div className="-mx-5 mt-3 overflow-x-auto px-5 lg:mx-0 lg:px-0">
          <table className="w-full min-w-[640px] table-fixed border-separate border-spacing-1">
            <colgroup>
              <col className="w-[132px] lg:w-[220px]" />
              {weeks.map((week) => (
                <col key={week.start} />
              ))}
              <col />
            </colgroup>
            <thead>
              <tr>
                <td className={sticky} />
                {[...weeks.map((week) => week.label), "合計"].map((label) => (
                  <th key={label} scope="col" className="px-2.5 py-1 text-right text-[13px] font-medium tabular-nums text-ink-3 whitespace-nowrap">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map((group, g) => (
                <Fragment key={group.location?.id ?? "none"}>
                  <tr>
                    <th scope="rowgroup" className={`${sticky} ${g > 0 ? "pt-5" : "pt-1"} text-left text-[15px] font-semibold text-ink`}>
                      <span className="flex h-9 items-center gap-2">
                        <LocationDot id={group.location?.id} />
                        {group.location?.name ?? "未設分部"}
                      </span>
                    </th>
                    {[...sums(group.rows), sumBy(group.rows, (row) => row.total)].map((value, i) => (
                      <td key={i} className={`${cell} h-9 ${g > 0 ? "pt-5" : "pt-1"} font-semibold text-ink`}>
                        {money(value)}
                      </td>
                    ))}
                  </tr>
                  {group.rows.map((row) => (
                    <tr key={row.key}>
                      <th scope="row" className={`${sticky} pr-2 text-left text-[14px] font-normal text-ink-2`}>
                        {row.lesson ? (
                          <Link href={`/lessons/${row.lesson.lessonId}`} className="block truncate pl-4 hover:underline">
                            {row.label}
                          </Link>
                        ) : (
                          <span className="block truncate pl-4">{row.label}</span>
                        )}
                      </th>
                      {row.cells.map((value, i) => (
                        <td
                          key={weeks[i].start}
                          className={`${cell} rounded-md ${value === null ? "bg-surface text-ink-3/60" : "text-ink"}`}
                          style={value === null ? undefined : tones.heat(group.location?.id, value / max)}
                        >
                          {value === null ? "–" : `$${formatMoney(value)}`}
                        </td>
                      ))}
                      <td className={`${cell} text-ink-2`}>{money(row.total)}</td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
            {groups.length > 1 && (
              <tfoot>
                <tr>
                  <th scope="row" className={`${sticky} pt-5 text-left text-[15px] font-semibold text-ink`}>
                    全部合計
                  </th>
                  {[...sums(allRows), sumBy(allRows, (row) => row.total)].map((value, i) => (
                    <td key={i} className={`${cell} pt-5 font-semibold text-ink`}>
                      {money(value)}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {dimension === "split" && groups.length > 0 && unsplit > 0 && (
        <p className="mt-2 text-[13px] text-ink-3">有 {unsplit} 門課還沒設分潤，沒算進來。</p>
      )}
    </section>
  );
};

export default WeekTable;
