"use client";

import { useMemo, useState } from "react";
import StudentAvatar from "@/components/StudentAvatar";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { recentPresence, type RosterRow } from "@/domains/attendance/rosterInsights";
import { studentDetailHref } from "@/lib/studentNav";
import CardStatusPill from "./CardStatusPill";
import EmptyState from "@/components/EmptyState";
import SortMenu, { type SortOption } from "@/components/SortMenu";
import PresenceDots from "@/components/PresenceDots";
import { PRESENCE_DOTS, groupRosterRows, rosterSubline, type StudentsTabSort } from "./studentsTab";

export const ROSTER_SORTS: SortOption<StudentsTabSort>[] = [
  { value: "grouped", label: "依來的頻率分組", short: "依頻率分組" },
  { value: "attention", label: "卡況要留意的優先", short: "卡況" },
  { value: "rate", label: "來得少的優先", short: "來的次數" },
  { value: "name", label: "依姓名", short: "姓名" },
];

/** 「最近 8 堂 ● 有來 ○ 沒來」——手機名單和桌面表格共用。 */
export const PresenceLegend = ({ count = PRESENCE_DOTS, className }: { count?: number; className?: string }) => (
  <span className={`flex items-center gap-1.5 text-xs text-ink-3 ${className ?? ""}`}>
    最近 {count} 堂
    <span className="inline-block size-[7px] rounded-full bg-primary-600" />
    有來
    <span className="inline-block size-[7px] rounded-full border-[1.5px] border-neutral-300" />
    沒來
  </span>
);

/** 每列圓點區塊的寬度：8 顆 7px＋7 個 3px 間距，讓沒幾堂的人也對齊。 */
const DOTS_WIDTH = PRESENCE_DOTS * 7 + (PRESENCE_DOTS - 1) * 3;

// 手機名單：依「常來／偶爾來／一個月以上沒來」分組，每列 名字＋上次來＋最近 8 堂圓點＋卡況。
// 用卡的人沒有「缺席」——空心點只是沒來，不是紅色。桌面用 RosterTable。
const RosterList = ({ rows }: { rows: RosterRow[] }) => {
  const [sort, setSort] = useState<StudentsTabSort>("grouped");
  const pathname = usePathname();
  const groups = useMemo(() => groupRosterRows(rows, sort), [rows, sort]);

  if (rows.length === 0) {
    return (
      <section>
        <h3 className="mb-2.5 text-[17px] font-semibold text-ink">名單</h3>
        <EmptyState kind="inline" title="還沒有學生加入這門課" />
      </section>
    );
  }

  return (
    <section>
      <div className="flex items-center justify-between gap-2">
        <PresenceLegend />
        <SortMenu sort={sort} options={ROSTER_SORTS} onChange={setSort} />
      </div>

      {groups.map((group) => (
        <div key={group.key}>
          {group.title && (
            <h4 className="m-0 pt-3 pb-0.5 text-[13px] font-semibold text-ink-2">
              {group.title} <span className="font-medium text-ink-3">{group.rows.length}</span>
            </h4>
          )}
          <ul className="m-0 list-none p-0">
            {group.rows.map((row) => (
              <li
                key={row.student.id}
                className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 border-b border-line py-2"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <StudentAvatar
                    src={row.student.avatarUrl}
                    alt=""
                    width={30}
                    height={30}
                    className="shrink-0 rounded-full"
                  />
                  <span className="flex min-w-0 flex-col">
                    <Link
                      href={studentDetailHref(row.student.id, pathname)}
                      className="truncate text-[15px] font-semibold text-ink hover:text-primary-700"
                    >
                      {row.student.name}
                    </Link>
                    <span className="truncate text-xs text-ink-3">{rosterSubline(row)}</span>
                  </span>
                </span>
                <span className="flex justify-end" style={{ width: DOTS_WIDTH }}>
                  <PresenceDots presence={recentPresence(row.student.attendances, PRESENCE_DOTS)} />
                </span>
                <CardStatusPill status={row.student.cardStatus} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
};

export default RosterList;
