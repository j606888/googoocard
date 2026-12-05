"use client";

import { useMemo } from "react";
import type { Lesson, LessonStudent } from "@/store/slices/lessons";
import {
  attentionItems,
  buildRosterRows,
} from "@/domains/attendance/rosterInsights";
import AttentionList from "./AttentionList";
import RosterList from "./RosterList";
import RosterTable from "./RosterTable";
import { todoItems } from "./studentsTab";
import TrialRoster from "../TrialRoster";
import TermRoster from "../TermRoster";
import BookingRoster from "../BookingRoster";

/**
 * 課程頁「學生」分頁（2026-12 改版）：上面是預計會來／體驗名單，接著「要處理 N」
 * （只有要老師做一件事的），再來是依「常來／偶爾來／一個月以上沒來」分組的名單。
 * 用卡的人沒有「缺席」——沒來是空心點，不是紅色；只有整期學生會曠課。
 * Phones get a slim list with card status; desktop gets a frozen-pane table with every date.
 */
const AttendanceOverview = ({
  lesson,
  students,
  variant = "expanded",
  onViewPeriod,
  onOpenStudent,
  rosters = true,
}: {
  lesson: Lesson;
  students: LessonStudent[];
  /**
   * 出席表上面要不要放名單：`true` = 整期＋預計會來＋體驗；`"bookings"` = 只放預計會來＋體驗
   * （桌面有整期時「整期名單」是自己的分頁）；`false` = 都不放。
   */
  rosters?: boolean | "bookings";
  /** `compact` = the phone 學生 tab: slimmer roster. */
  variant?: "compact" | "expanded";
  /** Desktop: open a taken period's record / a student in a side sheet. */
  onViewPeriod?: (periodId: number) => void;
  onOpenStudent?: (studentId: number) => void;
}) => {
  // Memoised for the identity, not the cost: the `?? []` would otherwise hand
  // the two memos below a fresh array on every render of a lesson with no
  // periods yet, so they would recompute for nothing.
  const periods = useMemo(() => lesson.periods ?? [], [lesson.periods]);

  const todos = useMemo(() => todoItems(attentionItems(students)), [students]);
  const rows = useMemo(
    () => buildRosterRows(students, periods),
    [students, periods]
  );

  const takenPeriodIds = useMemo(
    () => new Set(periods.filter((period) => period.attendanceTakenAt).map((period) => period.id)),
    [periods]
  );

  const compact = variant === "compact";

  return (
    <div className={compact ? "flex flex-col gap-5" : "flex flex-col gap-7"}>
      {rosters && (
        <>
          {rosters === true && <TermRoster lesson={lesson} />}
          <BookingRoster lesson={lesson} />
          <TrialRoster lesson={lesson} />
        </>
      )}
      {compact ? (
        <div className="flex flex-col gap-2">
          <AttentionList todos={todos} onOpenStudent={onOpenStudent} />
          <RosterList rows={rows} />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="max-w-[640px]">
            <AttentionList todos={todos} onOpenStudent={onOpenStudent} />
          </div>
          <RosterTable
            rows={rows}
            takenPeriodIds={takenPeriodIds}
            onViewPeriod={onViewPeriod}
            onOpenStudent={onOpenStudent}
          />
        </div>
      )}
    </div>
  );
};

export default AttendanceOverview;
