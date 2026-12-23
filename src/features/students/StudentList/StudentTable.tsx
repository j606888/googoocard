"use client";

import Link from "next/link";
import DataView, { DataViewColumn } from "@/components/DataView";
import { Student } from "@/store/slices/students";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { formatMoney } from "@/lib/money";
import { heatLevel } from "../StudentDetail/AttendSection/attendanceInsights";
import { HEAT } from "../StudentDetail/AttendSection/AttendInsights";
import { DanceBadges } from "./DanceBadge";
import {
  LOW_REMAINING_SESSIONS,
  NEEDS_RENEWAL_LABEL,
  NEEDS_RENEWAL_TAG,
  ROSTER_WEEKS,
  daysSinceLastAttend,
  lastAttendLabel,
  recentWeeks,
  remainingSessions,
} from "./studentFilters";
import { AvatarImg } from "@/components/StudentAvatar";

/**
 * 近 8 週每週一格，跟詳情頁的 13 週方格同一組深淺。8 週都沒來就改寫字
 * （「45 天前」「尚未上課」）——空方格說不出多久沒來，有卡沒來／已離開分區要的正是這個。
 */
const WeekDots = ({ student }: { student: Student }) => {
  const counts = recentWeeks(student);
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (total === 0) {
    return (
      <span className="text-[13px] tabular-nums text-ink-3">
        {lastAttendLabel(daysSinceLastAttend(student))}
      </span>
    );
  }
  return (
    <span
      role="img"
      aria-label={`近 ${ROSTER_WEEKS} 週出席 ${total} 堂，最近一次${lastAttendLabel(daysSinceLastAttend(student))}`}
      title={`最近一次：${lastAttendLabel(daysSinceLastAttend(student))}`}
      className="inline-grid gap-[3px]"
      style={{ gridTemplateColumns: `repeat(${ROSTER_WEEKS}, minmax(0, 1fr))` }}
    >
      {counts.map((count, index) => (
        <span
          key={index}
          title={`${count} 堂`}
          className={`block w-2.5 h-2.5 lg:w-3 lg:h-3 rounded-[3px] ${HEAT[heatLevel(count)]}`}
        />
      ))}
    </span>
  );
};

/** 表頭與欄寬：名單和它的骨架共用，資料進來時欄位不會跳。 */
const COLUMN_LAYOUT = {
  name: { header: "學生", width: "minmax(200px,2.2fr)" },
  styles: { header: "上完的程度", width: "minmax(0,1.5fr)" },
  remaining: { header: "剩餘", width: "80px" },
  weeks: { header: `近 ${ROSTER_WEEKS} 週出席`, width: "128px" },
  status: { header: "狀態", width: "minmax(0,1fr)" },
} as const;

/**
 * 學生名單（手機是兩行的清單列、桌面是表格，同一份 DOM，見 `DataView`）。
 * 狀態用字寫（已經沒卡、未付 $X），不用膠囊；要處理的事才上琥珀色。
 *
 * 整列可點：primary 那格是真的 `<Link>`（手機，進整頁詳情）或 `<button>`
 * （桌面，開右側抽屜），用 `after:absolute after:inset-0` 撐滿整列，鍵盤也點得到。
 */
const StudentTable = ({
  students,
  selectedId = null,
  onSelect,
  hideHeader = false,
}: {
  students: Student[];
  selectedId?: number | null;
  /** 有給就是桌面抽屜模式（按鈕）；沒給就是手機（連到學生頁）。 */
  onSelect?: (student: Student) => void;
  hideHeader?: boolean;
}) => {
  const stretched =
    "flex items-center gap-3 min-w-0 text-left cursor-pointer after:absolute after:inset-0 after:content-[''] after:rounded-xl focus-visible:outline-none focus-visible:after:ring-[3px] focus-visible:after:ring-primary-300 focus-visible:after:ring-inset";

  const columns: DataViewColumn<Student>[] = [
    {
      key: "name",
      ...COLUMN_LAYOUT.name,
      role: "primary",
      render: (student) => {
        const otherTag = student.tags?.find((tag) => tag.name !== NEEDS_RENEWAL_TAG);
        const body = (
          <>
            <AvatarImg src={student.avatarUrl} alt="" className="w-10 h-10 rounded-full object-cover shrink-0" />
            <span className="flex items-center gap-1.5 min-w-0">
              <span className="text-[15px] font-medium text-ink truncate">{student.name}</span>
              <span className="text-[13px] tabular-nums text-ink-3 shrink-0">#{student.number}</span>
              {student.appleLogin && (
                <span
                  title="用 Apple 登入 App，沒有 LINE"
                  className="ml-1 shrink-0 rounded bg-neutral-100 px-1.5 py-px text-[11px] font-semibold leading-4 text-neutral-700"
                >
                  Apple
                </span>
              )}
              {student.accountDeleted && <span className="ml-1 shrink-0 text-[13px] text-ink-3">帳號已刪除</span>}
              {student.lineBound && !student.appleLogin && (
                <span
                  title="已綁定 LINE，可以收到通知"
                  className="ml-1 shrink-0 rounded px-1.5 py-px text-[11px] font-semibold leading-4 text-[#06A346] bg-[#E6F8EE]"
                >
                  LINE
                </span>
              )}
              {otherTag && <span className="text-[13px] text-ink-3 truncate">{otherTag.name}</span>}
            </span>
          </>
        );
        return onSelect ? (
          <button
            type="button"
            onClick={() => onSelect(student)}
            aria-current={student.id === selectedId ? "true" : undefined}
            className={stretched}
          >
            {body}
          </button>
        ) : (
          <Link href={`/students/${student.id}`} className={stretched}>
            {body}
          </Link>
        );
      },
    },
    {
      key: "styles",
      ...COLUMN_LAYOUT.styles,
      hideOnMobile: (student) => Object.keys(student.danceLevels ?? {}).length === 0,
      render: (student) => (
        <span className="flex flex-wrap gap-x-3 gap-y-1">
          <DanceBadges levels={student.danceLevels} variant="plain" />
        </span>
      ),
    },
    {
      key: "remaining",
      ...COLUMN_LAYOUT.remaining,
      render: (student) => {
        const remaining = remainingSessions(student);
        return (
          <span
            className={cn(
              "tabular-nums",
              remaining === 0
                ? "text-ink-3"
                : remaining <= LOW_REMAINING_SESSIONS
                  ? "text-warning-800 font-semibold"
                  : "text-ink"
            )}
          >
            剩 {remaining} 堂
          </span>
        );
      },
    },
    {
      key: "weeks",
      ...COLUMN_LAYOUT.weeks,
      render: (student) => <WeekDots student={student} />,
    },
    {
      key: "status",
      ...COLUMN_LAYOUT.status,
      role: "trailing",
      render: (student) => {
        const needsRenewal = student.tags?.some((tag) => tag.name === NEEDS_RENEWAL_TAG);
        const unpaid = student.unpaidAmount ?? 0;
        const states = [
          needsRenewal && NEEDS_RENEWAL_LABEL,
          student.hasUnpaidCard && `未付${unpaid > 0 ? ` $${formatMoney(unpaid)}` : ""}`,
        ].filter(Boolean);
        if (states.length === 0) return null;
        return (
          <span className="text-[13px] font-semibold tabular-nums whitespace-nowrap text-warning-800">
            {states.join(" · ")}
          </span>
        );
      },
    },
  ];

  return (
    <DataView
      columns={columns}
      rows={students}
      rowKey={(student) => student.id}
      hideHeader={hideHeader}
      rowClassName={(student) =>
        cn("hover:bg-surface", student.id === selectedId && "bg-primary-50 hover:bg-primary-50")
      }
    />
  );
};

const SKELETON_ROWS = [0, 1, 2, 3, 4];
const SKELETON_NAME_WIDTHS = ["w-20", "w-28", "w-16", "w-24", "w-20"];
const SKELETON_OPACITY = ["", "", "opacity-75", "opacity-50", "opacity-25"];

/** 名單載入中：同一個 `DataView`、真的表頭，只有資料是骨架。 */
export const StudentTableSkeleton = () => {
  const columns: DataViewColumn<number>[] = [
    {
      key: "name",
      ...COLUMN_LAYOUT.name,
      role: "primary",
      render: (i) => (
        <span className="flex items-center gap-3">
          <Skeleton className="size-10 shrink-0" />
          <Skeleton className={`h-3.5 ${SKELETON_NAME_WIDTHS[i]}`} />
        </span>
      ),
    },
    {
      key: "styles",
      ...COLUMN_LAYOUT.styles,
      render: () => <Skeleton className="h-3 w-12" />,
    },
    { key: "remaining", ...COLUMN_LAYOUT.remaining, render: () => <Skeleton className="h-3 w-12" /> },
    {
      key: "weeks",
      ...COLUMN_LAYOUT.weeks,
      render: () => (
        <span
          className="inline-grid gap-[3px]"
          style={{ gridTemplateColumns: `repeat(${ROSTER_WEEKS}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: ROSTER_WEEKS }, (_, index) => (
            <Skeleton key={index} className="w-2.5 h-2.5 lg:w-3 lg:h-3 rounded-[3px]" />
          ))}
        </span>
      ),
    },
    {
      key: "status",
      ...COLUMN_LAYOUT.status,
      role: "trailing",
      render: (i) => (i % 2 === 0 ? <Skeleton className="h-3 w-14" /> : null),
    },
  ];

  return (
    <DataView
      columns={columns}
      rows={SKELETON_ROWS}
      rowKey={(i) => i}
      rowClassName={(i) => SKELETON_OPACITY[i]}
    />
  );
};

export default StudentTable;
