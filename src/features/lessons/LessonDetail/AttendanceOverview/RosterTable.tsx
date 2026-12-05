"use client";

import { Fragment, useMemo, useState } from "react";
import StudentAvatar from "@/components/StudentAvatar";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { endOfDay, format, isToday } from "date-fns";
import { Search } from "lucide-react";
import type { RosterRow } from "@/domains/attendance/rosterInsights";
import { studentDetailHref } from "@/lib/studentNav";
import EmptyState from "@/components/EmptyState";
import SortMenu from "@/components/SortMenu";
import { groupRosterRows, rosterSubline, type StudentsTabSort } from "./studentsTab";
import { ROSTER_SORTS } from "./RosterList";
import CardStatusPill from "./CardStatusPill";

// 用卡的人想來再來，沒有「缺席」：有來實心、沒來空心，都不用紅色（整期學生的請假／曠課
// 在「整期名單」分頁看，這裡的資料分不出請假）。
const CELL_STYLES = {
  attended: "bg-primary-600",
  absent: "border-[1.5px] border-neutral-300",
  not_started: "border-[1.5px] border-dashed border-neutral-200",
} as const;
const CELL_LABELS = { attended: "有來", absent: "沒來", not_started: "還沒點名" } as const;

/** Width of the frozen 學生 column, in px — the 來了 column sticks right after it. */
const NAME_COL = 260;

/**
 * Desktop roster: a spreadsheet with frozen panes. 學生 and 來了 stay put while
 * the dates scroll sideways — newest next to the names, older further right —
 * and the header stays put while the rows scroll. Only today and past periods
 * get a column; future ones have nothing to show yet. 預設依「常來／偶爾來／
 * 一個月以上沒來」分組，組標題是表格裡的一列。
 */
const RosterTable = ({
  rows,
  takenPeriodIds,
  onViewPeriod,
  onOpenStudent,
}: {
  rows: RosterRow[];
  /** Periods with attendance taken — their column headers open the record. */
  takenPeriodIds?: Set<number>;
  onViewPeriod?: (periodId: number) => void;
  /** Open the student in place instead of navigating to their page. */
  onOpenStudent?: (studentId: number) => void;
}) => {
  const pathname = usePathname();
  const [sort, setSort] = useState<StudentsTabSort>("grouped");
  const [query, setQuery] = useState("");

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return groupRosterRows(rows, sort)
      .map((group) => ({
        ...group,
        rows: q ? group.rows.filter((row) => row.student.name.toLowerCase().includes(q)) : group.rows,
      }))
      .filter((group) => group.rows.length > 0);
  }, [rows, sort, query]);

  if (rows.length === 0) {
    return (
      <section>
        <h2 className="mb-2.5 text-[15px] font-bold text-neutral-900">名單</h2>
        <EmptyState kind="inline" title="還沒有學生加入這門課" />
      </section>
    );
  }

  const dueBy = endOfDay(new Date()).getTime();
  // Column order, newest first. Every row has the same periods in the same order.
  const columnIndexes = rows[0].cells
    .map((cell, index) => ({ cell, index }))
    .filter(({ cell }) => new Date(cell.startTime).getTime() <= dueBy)
    .reverse();

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="mr-1 text-base font-semibold text-ink">
          名單 <span className="font-normal text-ink-3">{rows.length} 位</span>
        </h2>
        <span className="flex-1" />
        <label className="flex h-9 w-48 items-center gap-2 rounded-lg bg-band px-3 focus-within:ring-[3px] focus-within:ring-primary-300">
          <Search className="size-4 shrink-0 text-ink-3" />
          <input
            aria-label="搜尋學生"
            placeholder="搜尋學生"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-3"
          />
        </label>
        <SortMenu sort={sort} options={ROSTER_SORTS} onChange={setSort} />
      </div>

      <div className="max-h-[600px] overflow-auto">
        <table className="w-max min-w-full table-fixed border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr>
              <th
                className="sticky top-0 left-0 z-30 border-b border-neutral-200 bg-white px-4 py-3 text-left font-medium text-neutral-500"
                style={{ width: NAME_COL, minWidth: NAME_COL }}
              >
                學生
              </th>
              <th
                className="sticky top-0 z-30 w-16 min-w-16 border-r border-b border-neutral-200 bg-white px-3.5 py-3 text-right font-medium text-neutral-500 shadow-[6px_0_8px_-6px_rgba(16,28,23,0.18)]"
                style={{ left: NAME_COL }}
              >
                來了
              </th>
              {columnIndexes.map(({ cell }) => {
                const today = isToday(new Date(cell.startTime));
                return (
                  <th
                    key={cell.periodId}
                    className={`sticky top-0 z-20 w-[68px] min-w-[68px] border-b border-neutral-200 bg-white px-1 py-3 text-center text-xs font-medium whitespace-nowrap ${
                      today ? "text-warning-900" : "text-neutral-500"
                    }`}
                  >
                    {onViewPeriod && takenPeriodIds?.has(cell.periodId) ? (
                      <button
                        type="button"
                        onClick={() => onViewPeriod(cell.periodId)}
                        className="cursor-pointer rounded px-1 py-0.5 tabular-nums hover:bg-neutral-100 hover:text-primary-700"
                      >
                        {today ? "今天" : format(new Date(cell.startTime), "M/d")}
                      </button>
                    ) : today ? (
                      "今天"
                    ) : (
                      <span className="tabular-nums">{format(new Date(cell.startTime), "M/d")}</span>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {groups.map((group) => (
              <Fragment key={group.key}>
                {group.title && (
                  <tr>
                    <th
                      scope="colgroup"
                      className="sticky left-0 z-10 border-b border-neutral-100 bg-white px-4 pt-4 pb-1.5 text-left text-[13px] font-semibold text-ink-2"
                      style={{ width: NAME_COL, minWidth: NAME_COL }}
                    >
                      {group.title} <span className="font-medium text-ink-3">{group.rows.length}</span>
                    </th>
                    <td colSpan={columnIndexes.length + 1} className="border-b border-neutral-100" />
                  </tr>
                )}
                {group.rows.map((row) => (
                  <tr key={row.student.id} className="group">
                    <td
                      className="sticky left-0 z-10 border-b border-neutral-100 bg-white px-4 py-2 group-hover:bg-neutral-50"
                      style={{ width: NAME_COL, minWidth: NAME_COL, maxWidth: NAME_COL }}
                    >
                      <span className="flex items-center gap-2.5">
                        <StudentAvatar src={row.student.avatarUrl} alt="" width={28} height={28} className="shrink-0 rounded-full" />
                        <span className="flex min-w-0 flex-1 flex-col">
                          {onOpenStudent ? (
                            <button
                              type="button"
                              onClick={() => onOpenStudent(row.student.id)}
                              className="cursor-pointer truncate text-left text-sm font-semibold text-neutral-900 hover:text-primary-700"
                            >
                              {row.student.name}
                            </button>
                          ) : (
                            <Link
                              href={studentDetailHref(row.student.id, pathname)}
                              className="truncate text-sm font-semibold text-neutral-900 hover:text-primary-700"
                            >
                              {row.student.name}
                            </Link>
                          )}
                          <span className="truncate text-xs text-ink-3">{rosterSubline(row)}</span>
                        </span>
                        <CardStatusPill status={row.student.cardStatus} />
                      </span>
                    </td>
                    <td
                      className="sticky z-10 border-r border-b border-neutral-100 border-r-neutral-200 bg-white px-3.5 py-2 text-right font-semibold whitespace-nowrap tabular-nums text-neutral-700 shadow-[6px_0_8px_-6px_rgba(16,28,23,0.18)] group-hover:bg-neutral-50"
                      style={{ left: NAME_COL }}
                    >
                      {row.attended}/{row.taken}
                    </td>
                    {columnIndexes.map(({ cell, index }) => {
                      const status = row.cells[index].status;
                      const label = `${format(new Date(cell.startTime), "M/d")} ${CELL_LABELS[status]}`;
                      return (
                        <td
                          key={cell.periodId}
                          className="border-b border-neutral-100 text-center group-hover:bg-neutral-50"
                        >
                          <span
                            role="img"
                            aria-label={label}
                            title={label}
                            className={`inline-block size-3 rounded-full align-middle ${CELL_STYLES[status]}`}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
        {groups.length === 0 && (
          <p className="px-4 py-6 text-sm text-neutral-500">沒有符合的學生</p>
        )}
      </div>

      <div className="flex items-center gap-3.5 text-xs text-neutral-500">
        <Legend className={CELL_STYLES.attended} label="有來" />
        <Legend className={CELL_STYLES.absent} label="沒來" />
        <Legend className={`bg-white ${CELL_STYLES.not_started}`} label="還沒點名" />
        <span className="ml-auto">來了 / 已點名堂數</span>
      </div>
    </section>
  );
};

const Legend = ({ className, label }: { className: string; label: string }) => (
  <span className="flex items-center gap-1">
    <span className={`box-border size-2.5 rounded-full ${className}`} />
    {label}
  </span>
);

export default RosterTable;
