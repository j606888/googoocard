"use client";

import { useMemo } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  type AttendanceRecord,
  type Lesson,
  type LessonStudent,
  useGetAttendanceQuery,
  useGetPeriodBookingsQuery,
  useGetPeriodTermQuery,
} from "@/store/slices/lessons";
import StudentAvatar from "@/components/StudentAvatar";
import { formatMoney, formatShare } from "@/lib/money";
import { lessonDropInOptions } from "@/lib/dropInOptions";
import { studentDetailHref } from "@/lib/studentNav";
import { cardRunningOutNote } from "@/hooks/attendanceFlow";
import { missedThisTime } from "@/domains/attendance/rosterInsights";
import PendingStudents from "./PendingStudents";
import { ConfirmDropInForm } from "./DropInForm";
import type { ShareRow } from "./PeriodShareSummary";

/**
 * 單堂紀錄（2026-12 改版）：手機的點名完成頁（`CheckPeriodSuccess`）和電腦的右側抽屜
 * （`PeriodRecordSheet`）共用同一份內容——兩個大數字、待處理、來的人（卡名、快用完才標）、
 * 整期沒來的（請假／曠課，只有曠課是紅的）、一行灰字「最近常來、這次沒來」。
 * 用卡上課的人想來再來，沒有「缺席」這回事，所以不再列紅色的缺席名單。
 */

// 已解決 = 扣了卡、付了單堂或報了整期（$0 的體驗卡 income 是 0，不能拿 income 判斷）。
const isResolved = (record: AttendanceRecord) => Boolean(record.cardName || record.dropIn || record.enrollment);

export const usePeriodRecord = ({
  lesson,
  periodId,
  roster,
}: {
  lesson: Lesson | undefined;
  periodId: number | null;
  /** `useGetLessonStudentsQuery` 的名冊；「最近常來、這次沒來」從這裡算。 */
  roster: LessonStudent[] | undefined;
}) => {
  const skip = periodId == null || !lesson;
  const args = { id: lesson?.id ?? 0, periodId: periodId ?? 0 };
  // `currentData`：換到另一堂時先不要顯示上一堂的名單。
  const { currentData: records } = useGetAttendanceQuery(args, { skip });
  // 整期：這堂涵蓋的整期學生與每人每堂價——有來沒來都算進這堂收入。
  const { currentData: term } = useGetPeriodTermQuery(args, { skip });
  // 預計會來的人：點完名沒來 = 「說會來、沒來」（只記錄，不進待處理）。
  const { currentData: periodBookings } = useGetPeriodBookingsQuery(args, { skip });

  const periods = lesson?.periods ?? [];
  const period = periods.find((p) => p.id === periodId);
  const taken = Boolean(period?.attendanceTakenAt);
  // 「剩幾堂」是課卡現在的剩餘數，只有最近點名的那一堂講「快用完」才不會被讀成當時的數字。
  const latestTakenId = [...periods]
    .filter((p) => p.attendanceTakenAt)
    .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime())[0]?.id;
  const isLatest = period != null && period.id === latestTakenId;

  return useMemo(() => {
    const all = records ?? [];
    const pending = all.filter((record) => !isResolved(record));
    const paid = all.filter(isResolved);
    const enrolled = term?.offered ? term.enrolled : [];
    const enrolledIds = new Set(enrolled.map((e) => e.student.id));
    const attendedIds = new Set(all.map((r) => r.studentId));
    const enrolledMissing = taken ? enrolled.filter((e) => !attendedIds.has(e.student.id)) : [];
    const perSessionOf = (studentId: number) => enrolled.find((e) => e.student.id === studentId)?.perSession;

    // 這堂收入 = 課卡／單堂（有來才算）＋ 整期（報名的人每人一份，來不來都算；
    // 這堂已經用課卡／單堂付的整期學生不重複算）。跟收入頁同一套（termShareForPeriod）。
    const income = Math.round(
      paid.filter((r) => r.cardName || r.dropIn).reduce((sum, r) => sum + r.income, 0) +
        enrolled.filter((e) => !e.paidOtherwise).reduce((sum, e) => sum + e.perSession, 0)
    );

    const bookedNoShows = taken
      ? (periodBookings?.bookings ?? []).filter((b) => !attendedIds.has(b.student.id) && !enrolledIds.has(b.student.id))
      : [];
    const bookedIds = new Set(bookedNoShows.map((b) => b.student.id));
    const regularsMissed =
      taken && periodId != null
        ? (roster ?? []).filter(
            (s) =>
              !attendedIds.has(s.id) &&
              !enrolledIds.has(s.id) &&
              !bookedIds.has(s.id) &&
              missedThisTime(s.attendances, periodId)
          )
        : [];

    // 截圖給夥伴的明細：來的人怎麼付、各算多少；整期沒來的也列（錢照算）。
    const shareRows: ShareRow[] = [
      ...paid.map((r) => ({
        key: `a${r.studentId}`,
        name: r.studentName,
        how: r.dropIn
          ? `單堂${r.dropIn.optionName ? ` · ${r.dropIn.optionName}` : ""}${r.dropIn.isPaid ? "" : "（未付）"}`
          : r.cardName
            ? `${r.cardName}${r.sessionsUsed > 1 ? ` −${r.sessionsUsed}` : ""}`
            : "整期",
        amount: r.dropIn || r.cardName ? r.income : (perSessionOf(r.studentId) ?? r.income),
      })),
      ...pending.map((r) => ({ key: `p${r.studentId}`, name: r.studentName, how: "還沒綁課卡", amount: null })),
      ...enrolledMissing
        .filter((e) => !e.paidOtherwise)
        .map((e) => ({
          key: `m${e.student.id}`,
          name: e.student.name,
          how: `整期 · ${e.onLeave ? "請假" : "曠課"}`,
          amount: e.perSession,
        })),
    ];

    return {
      period,
      records,
      loaded: records !== undefined,
      pending,
      paid,
      enrolled,
      enrolledMissing,
      perSessionOf,
      income,
      bookedNoShows,
      regularsMissed,
      shareRows,
      isLatest,
    };
  }, [records, term, periodBookings, roster, taken, periodId, period, isLatest]);
};

export type PeriodRecordData = ReturnType<typeof usePeriodRecord>;

/** 最上面的兩個大數字：「8 人 來上課」「$2,125 這堂收入」。 */
export const PeriodRecordFigures = ({ data }: { data: PeriodRecordData }) => (
  <dl className="flex gap-6">
    <div className="flex flex-col-reverse">
      <dt className="text-[13px] text-ink-2">來上課</dt>
      <dd className="text-2xl font-bold tabular-nums text-ink">{data.records?.length ?? 0} 人</dd>
    </div>
    <div className="flex flex-col-reverse">
      <dt className="text-[13px] text-ink-2">這堂收入</dt>
      <dd className="text-2xl font-bold tabular-nums text-ink">${formatMoney(data.income)}</dd>
    </div>
    {data.pending.length > 0 && (
      <div className="flex flex-col-reverse">
        <dt className="text-[13px] text-warning-950">待處理</dt>
        <dd className="text-2xl font-bold tabular-nums text-warning-950">{data.pending.length} 人</dd>
      </div>
    )}
  </dl>
);

const dropInOf = (record: AttendanceRecord) => record.dropIn;

const AmberTag = ({ children }: { children: React.ReactNode }) => (
  <span className="shrink-0 rounded-[5px] bg-warning-100 px-1.5 py-px text-[11px] font-medium text-warning-900">
    {children}
  </span>
);

/**
 * 待處理（選卡／買卡／單堂，跟以前一樣）＋ 來的人 ＋ 整期沒來的 ＋ 灰字「最近常來、這次沒來」。
 * `onOpenStudent` 給了（電腦抽屜）就開學生抽屜，沒給就進學生頁。
 */
export const PeriodRecordList = ({
  data,
  lesson,
  onOpenStudent,
  parts = ["pending", "people", "missed"],
}: {
  data: PeriodRecordData;
  lesson: Lesson;
  onOpenStudent?: (studentId: number) => void;
  /** 只畫其中幾段（下課結帳頁把三段拆開、中間插「要收的錢」「該續卡了」）。預設全部。 */
  parts?: ("pending" | "people" | "missed")[];
}) => {
  const router = useRouter();
  const pathname = usePathname();
  const openStudent = (studentId: number) =>
    onOpenStudent ? onOpenStudent(studentId) : router.push(studentDetailHref(studentId, pathname));
  const dropInOptions = lessonDropInOptions(lesson);
  const { period } = data;
  const showPending = parts.includes("pending") && data.pending.length > 0 && period;
  const showPeople = parts.includes("people") && (data.paid.length > 0 || data.enrolledMissing.length > 0);
  const showMissed = parts.includes("missed") && (data.regularsMissed.length > 0 || data.bookedNoShows.length > 0);
  // 什麼都沒有就不佔位（結帳頁把三段拆開各放一次，空的那段不能留下一格空白）。
  if (!showPending && !showPeople && !showMissed) return null;

  return (
    <div className="flex flex-col gap-4">
      {showPending && period && (
        <PendingStudents records={data.pending} lesson={lesson} periodId={period.id} />
      )}

      {showPeople && (
        <ul className="flex flex-col">
          {data.paid.map((record) => {
            const runningOut =
              data.isLatest && record.cardName && !record.dropIn
                ? cardRunningOutNote(record.remainingSessions)
                : null;
            const cardUnpaid = !dropInOf(record) && (record.cardUnpaidAmount ?? 0) > 0;
            const dropIn = record.dropIn;
            const line2 = dropIn
              ? [
                  "單堂",
                  dropIn.optionName,
                  dropIn.isPaid ? (dropIn.paymentMethod === "TRANSFER" ? "轉帳" : "現金") : null,
                ]
                  .filter(Boolean)
                  .join(" · ")
              : record.cardName
                ? `${record.cardName}${record.sessionsUsed > 1 ? ` · 扣 ${record.sessionsUsed} 堂` : ""}`
                : "整期";
            const amount = dropIn
              ? dropIn.amount
              : record.cardName
                ? record.income
                : (data.perSessionOf(record.studentId) ?? record.income);
            return (
              <li key={record.studentId} className="flex min-h-13 items-center gap-3 border-b border-line py-2">
                <StudentAvatar
                  src={record.studentAvatarUrl}
                  width={36}
                  height={36}
                  className="size-9 shrink-0 rounded-full object-cover"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openStudent(record.studentId)}
                      className="min-w-0 cursor-pointer truncate text-left text-[15px] font-semibold text-ink hover:text-primary-700"
                    >
                      {record.studentName}
                    </button>
                    {runningOut && <AmberTag>{runningOut}</AmberTag>}
                    {dropIn && !dropIn.isPaid && <AmberTag>單堂未付</AmberTag>}
                    {cardUnpaid && <AmberTag>未付 ${formatMoney(record.cardUnpaidAmount ?? 0)}</AmberTag>}
                  </div>
                  <p className="truncate text-[13px] text-ink-2">{line2}</p>
                </div>
                {dropIn && !dropIn.isPaid && (
                  <ConfirmDropInForm
                    chargeId={dropIn.id}
                    amount={dropIn.amount}
                    optionName={dropIn.optionName}
                    options={dropInOptions}
                    studentName={record.studentName}
                  />
                )}
                <span className="min-w-13 shrink-0 text-right text-[15px] tabular-nums text-ink">
                  {dropIn ? `$${formatMoney(amount)}` : formatShare(amount)}
                </span>
              </li>
            );
          })}
          {data.enrolledMissing.map(({ student, onLeave, perSession, paidOtherwise }) => (
            <li key={`m${student.id}`} className="flex min-h-13 items-center gap-3 border-b border-line py-2">
              <StudentAvatar
                src={student.avatarUrl}
                width={36}
                height={36}
                className="size-9 shrink-0 rounded-full object-cover opacity-60"
              />
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => openStudent(student.id)}
                  className="block min-w-0 cursor-pointer truncate text-left text-[15px] font-semibold text-ink-2 hover:text-primary-700"
                >
                  {student.name}
                </button>
                {/* 整期學生沒來才有請假／曠課——只有曠課是紅的。 */}
                <p className="truncate text-[13px] text-ink-2">
                  整期 ·{" "}
                  {onLeave ? "請假" : <span className="font-medium text-danger-700">曠課</span>}
                  {" · 照算"}
                </p>
              </div>
              {!paidOtherwise && (
                <span className="min-w-13 shrink-0 text-right text-[15px] tabular-nums text-ink">
                  {formatShare(perSession)}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {showMissed && (
        <div className="flex flex-col gap-1 rounded-xl bg-neutral-50 px-3.5 py-3 text-sm leading-normal text-ink-2">
          {data.regularsMissed.length > 0 && (
            <p>常來、這次沒來：{data.regularsMissed.map((s) => s.name).join("、")}</p>
          )}
          {data.bookedNoShows.length > 0 && (
            <p>說會來、這次沒來：{data.bookedNoShows.map((b) => b.student.name).join("、")}</p>
          )}
        </div>
      )}
    </div>
  );
};
