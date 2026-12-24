import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Plus, ReceiptText } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import {
  type Lesson,
  type Period,
  useGetLessonQuery,
  useGetLessonStudentsQuery,
  useGetLessonAgendaQuery,
} from "@/store/slices/lessons";
import { PeriodSettlementLink } from "@/features/settlement/SettlementLinks";
import DayCollections from "./DayCollections";
import CheckoutDues from "./CheckoutDues";
import AssistantDone from "./AssistantDone";
import AddLatecomerDrawer from "./AddLatecomerDrawer";
import { parseQueue, queueParam, queuePosition } from "../attendanceQueue";
import { useMyRole } from "@/hooks/useIsAdmin";
import { formatMoney } from "@/lib/money";
import { toTaipeiDateKey } from "@/lib/taipei-date";
import { Button } from "@/components/ui/button";
import { buildToday } from "@/features/today/today";
import RenewalNudge from "./RenewalNudge";
import PeriodShareSummary from "./PeriodShareSummary";
import { duesOf, renewalCandidates } from "./periodSummary";
import { PeriodRecordList, usePeriodRecord } from "./PeriodRecord";

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

/** 「12/3（四）」＋「19:30–20:30」。 */
export const periodWhen = (period: Pick<Period, "startTime" | "endTime">) => {
  const start = new Date(period.startTime);
  return {
    date: `${format(start, "M/d")}（${WEEKDAYS[start.getDay()]}）`,
    time: `${format(start, "HH:mm")}–${format(new Date(period.endTime), "HH:mm")}`,
  };
};

/**
 * 上一堂／下一堂只在「已點名」的時段之間移動；「第 9 / 10 堂」是在全部時段裡的第幾堂。
 * 手機頁和電腦抽屜共用。
 */
export const usePeriodPager = (lesson: Lesson | undefined, periodId: number | null) =>
  useMemo(() => {
    const periods = [...(lesson?.periods ?? [])].sort(
      (a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime()
    );
    const taken = periods.filter((p) => p.attendanceTakenAt);
    const takenIndex = taken.findIndex((p) => p.id === periodId);
    return {
      number: periods.findIndex((p) => p.id === periodId) + 1,
      total: periods.length,
      older: takenIndex > 0 ? taken[takenIndex - 1] : null,
      newer: takenIndex >= 0 && takenIndex < taken.length - 1 ? taken[takenIndex + 1] : null,
    };
  }, [lesson?.periods, periodId]);

/** 頂列中間的「‹ 第 9 / 10 堂 ›」。 */
export const PeriodPager = ({
  pager,
  onSelect,
}: {
  pager: ReturnType<typeof usePeriodPager>;
  onSelect: (periodId: number) => void;
}) => (
  <div className="flex items-center text-sm tabular-nums text-ink-2">
    <button
      type="button"
      aria-label="前一堂"
      disabled={!pager.older}
      onClick={() => pager.older && onSelect(pager.older.id)}
      className="grid size-11 cursor-pointer place-items-center rounded-lg hover:bg-neutral-100 disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent"
    >
      <ChevronLeft className="size-5" />
    </button>
    {pager.number > 0 && (
      <span>
        第 {pager.number} / {pager.total} 堂
      </span>
    )}
    <button
      type="button"
      aria-label="後一堂"
      disabled={!pager.newer}
      onClick={() => pager.newer && onSelect(pager.newer.id)}
      className="grid size-11 cursor-pointer place-items-center rounded-lg hover:bg-neutral-100 disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent"
    >
      <ChevronRight className="size-5" />
    </button>
  </div>
);

/** 頁尾：實心「修改這堂點名」＋旁邊一顆方的「收入明細（截圖用）」。 */
export const PeriodRecordActions = ({
  editHref,
  onShare,
}: {
  editHref: string;
  onShare: () => void;
}) => (
  <div className="flex gap-2.5">
    <Button asChild size="lg" className="flex-1">
      <Link href={editHref}>修改這堂點名</Link>
    </Button>
    <Button
      type="button"
      variant="secondary"
      size="lg"
      className="w-13 shrink-0 px-0"
      aria-label="收入明細（截圖用）"
      title="收入明細（截圖用）"
      onClick={onShare}
    >
      <ReceiptText className="size-5" />
    </Button>
  </div>
);

/**
 * 下課結帳（手機頁，2026-12 起取代「點名完成」；電腦開在課程頁右側的 `PeriodRecordSheet`）。
 * 由上到下：要收的錢（當場收現金／轉帳）→ 還沒決定怎麼付的（沒卡、多張卡）→ 該續卡了 →
 * 常來這次沒來 → 來上課的人 → 這天現場收的錢。沒有東西要結的舊時段，標題就是日期（單堂紀錄）。
 *
 * - 小幫手（role `assistant`）先看簡版 `AssistantDone`；`?full=1` 看完整的結帳。
 * - `?queue=`：從今天頁一堂接一堂補點名時，底部按鈕去下一堂（`attendanceQueue.ts`）。
 * - `?justSubmitted=1`：剛點完名，底部才有「接著點名／回今天」。
 */
const CheckPeriodSuccess = () => {
  const { id, periodId } = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  // Present only right after CheckPeriod/EditPeriod submit — distinguishes
  // that moment from browsing back to this same record later
  // (period list, unpaid bell, income calendar all link here plainly).
  const justSubmitted = searchParams.get("justSubmitted") === "1";
  const queue = parseQueue(searchParams.get("queue"));
  const queuePos = queuePosition(queue, Number(periodId));
  const assistantView = useMyRole() === "assistant" && searchParams.get("full") !== "1";
  const [shareOpen, setShareOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);

  const { data: lesson } = useGetLessonQuery(id as string);
  const { data: rosterStudents, isLoading: isRosterLoading } = useGetLessonStudentsQuery({ id: Number(id) });
  const record = usePeriodRecord({ lesson, periodId: Number(periodId), roster: rosterStudents });
  const pager = usePeriodPager(lesson, Number(periodId));
  const { period } = record;

  // 今天還有下一堂要點名的話，頁尾直接給一顆去那一堂（同今天頁的挑法：只挑今天的課）。
  const { data: agenda } = useGetLessonAgendaQuery();
  const nextToday = useMemo(() => {
    const view = buildToday(agenda?.periods ?? [], new Date(), agenda?.myTeacherId ?? null);
    return (
      [...(view.heroIsToday && view.hero ? [view.hero] : []), ...view.later]
        .map((row) => row.period)
        .find((p) => !p.attendanceTakenAt && p.id !== Number(periodId)) ?? null
    );
  }, [agenda, periodId]);

  const when = period ? periodWhen(period) : null;
  const editHref = `/lessons/${id}/periods/${periodId}/check-edit`;
  // 名冊也要等：不然「常來、這次沒來」晚一拍才跳出來。
  const loading = !record.loaded || !lesson || isRosterLoading;

  const records = record.records ?? [];
  const dues = duesOf(records);
  const renewals = renewalCandidates(records, record.isLatest);
  const hasWork = dues.length > 0 || record.pending.length > 0;
  const title = assistantView ? "點名完成" : justSubmitted || hasWork ? "下課結帳" : (when?.date ?? "");
  const taken = Boolean(period?.attendanceTakenAt);

  // 底部那一顆：補點名隊伍的下一堂 → 今天的下一堂 → 回今天。平常回頭看紀錄時沒有。
  const next = queuePos?.next
    ? {
        href: `/lessons/${queuePos.next.lessonId}/periods/${queuePos.next.periodId}/check${queueParam(queue, "?")}`,
        label: `${assistantView ? "點名完成" : "結帳完成"} · 補下一堂（${queuePos.index + 1} / ${queuePos.total}）`,
      }
    : justSubmitted && nextToday
      ? {
          href: `/lessons/${nextToday.lesson.id}/periods/${nextToday.id}/check`,
          label: `接著點名 · ${format(new Date(nextToday.startTime), "HH:mm")} ${nextToday.lesson.name}`,
        }
      : justSubmitted || queuePos
        ? { href: "/today", label: queuePos ? "都補完了 · 回今天" : "回今天" }
        : null;

  return (
    <>
      {/* 頂列：回時段、‹ 第 9 / 10 堂 ›。右邊留一樣寬，讓中間的翻頁置中。 */}
      <div className="mx-auto flex w-full max-w-md items-center justify-between border-b border-line px-3 py-1 lg:max-w-2xl lg:px-6">
        <Link
          href={`/lessons/${id}`}
          className="flex min-h-11 min-w-20 items-center gap-0.5 rounded-lg px-2 text-[15px] font-semibold text-primary-800 hover:bg-primary-50"
        >
          <ChevronLeft aria-hidden="true" className="size-5" />
          時段
        </Link>
        <PeriodPager
          pager={pager}
          onSelect={(target) => router.replace(`/lessons/${id}/periods/${target}/check-success`)}
        />
        <span className="min-w-20 pr-2 text-right text-[13px] tabular-nums text-ink-2">
          {queuePos && `補點名 ${queuePos.index} / ${queuePos.total}`}
        </span>
      </div>

      {/* 這頁不掛 BottomNav（見 BottomNav 的 HIDDEN_ON）。桌面置中——點名結果是逐列的清單，全寬拉開反而難讀。 */}
      <div
        className={`mx-auto flex w-full max-w-md flex-col gap-6 px-5 pt-5 lg:max-w-2xl lg:px-8 ${next ? "pb-32" : "pb-10"}`}
      >
        <div>
          {lesson && when && (
            <p className="truncate text-[13px] tabular-nums text-ink-3">
              {lesson.name} · {title === when.date ? when.time : `${when.date} ${when.time}`}
            </p>
          )}
          {when ? (
            <h1 className="text-[28px] font-bold leading-tight tabular-nums text-ink">{title}</h1>
          ) : (
            <Skeleton className="h-8 w-44" />
          )}
          <div className="mt-1">
            {loading ? (
              <Skeleton className="h-5 w-52" />
            ) : assistantView ? (
              <p className="text-sm tabular-nums text-ink-2">{records.length} 人到了</p>
            ) : (
              <p className="text-sm tabular-nums text-ink-2">
                {records.length} 人來上課 · 這堂收入 ${formatMoney(record.income)}
                {record.pending.length > 0 && (
                  <span className="font-medium text-warning-900"> · {record.pending.length} 人還沒決定怎麼付</span>
                )}
              </p>
            )}
          </div>
        </div>

        {loading || !lesson ? (
          <div className="flex flex-col gap-3">
            {Array.from({ length: 5 }).map((_, index) => (
              <div className="flex items-center gap-3" key={index}>
                <Skeleton className="size-9 shrink-0 rounded-full" />
                <div className="flex flex-1 flex-col gap-1.5">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-3 w-32" />
                </div>
                <Skeleton className="h-4 w-12" />
              </div>
            ))}
          </div>
        ) : assistantView ? (
          <AssistantDone
            records={records}
            teacherName={lesson.teachers[0] ? `${lesson.teachers[0].name} 老師` : null}
            owing={dues.length}
            noCard={record.pending.length}
            editHref={editHref}
            fullHref={`/lessons/${id}/periods/${periodId}/check-success?full=1${queueParam(queue, "&")}`}
            justSubmitted={justSubmitted}
          />
        ) : (
          <>
            <CheckoutDues dues={dues} />

            <PeriodRecordList data={record} lesson={lesson} parts={["pending"]} />

            <RenewalNudge
              candidates={renewals}
              danceLevelsOf={(studentId) => rosterStudents?.find((student) => student.id === studentId)?.danceLevels}
            />

            <PeriodRecordList data={record} lesson={lesson} parts={["missed"]} />

            <section aria-labelledby="period-people-heading" className="flex flex-col gap-1">
              <h2 id="period-people-heading" className="text-[17px] font-semibold text-ink">
                來上課的人
              </h2>
              <PeriodRecordList data={record} lesson={lesson} parts={["people"]} />
              {taken && (
                <div>
                  <button
                    type="button"
                    onClick={() => setAddOpen(true)}
                    className="mt-2 flex min-h-11 cursor-pointer items-center gap-1 rounded-xl bg-primary-100 px-3.5 text-sm font-semibold text-primary-900 outline-none hover:bg-primary-200 focus-visible:ring-[3px] focus-visible:ring-primary-300"
                  >
                    <Plus aria-hidden="true" className="size-4" />
                    補一個人
                  </button>
                </div>
              )}
            </section>

            {period && <DayCollections date={toTaipeiDateKey(new Date(period.startTime))} />}
            {period && taken && (
              <PeriodSettlementLink locationId={lesson.location?.id} date={toTaipeiDateKey(new Date(period.startTime))} />
            )}

            {taken && <PeriodRecordActions editHref={editHref} onShare={() => setShareOpen(true)} />}

            {shareOpen && when && (
              <PeriodShareSummary
                lesson={lesson}
                when={`${when.date}${when.time}`}
                rows={record.shareRows}
                income={record.income}
                onClose={() => setShareOpen(false)}
              />
            )}
            {taken && period && when && (
              <AddLatecomerDrawer
                open={addOpen}
                onClose={() => setAddOpen(false)}
                lesson={lesson}
                periodId={period.id}
                periodLabel={when.date.replace(/（.）$/, "")}
                attendedIds={records.map((r) => r.studentId)}
                suggestedIds={record.regularsMissed.map((s) => s.id)}
              />
            )}
          </>
        )}
      </div>

      {next && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white lg:left-64">
          <div className="mx-auto max-w-md px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] lg:max-w-2xl lg:px-8">
            <Button asChild size="lg" className="w-full">
              <Link href={next.href}>{next.label}</Link>
            </Button>
          </div>
        </div>
      )}
    </>
  );
};

export default CheckPeriodSuccess;
