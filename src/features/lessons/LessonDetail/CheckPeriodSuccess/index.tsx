import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Check, ChevronLeft, ChevronRight, ReceiptText } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import {
  type Lesson,
  type Period,
  useGetLessonQuery,
  useGetLessonStudentsQuery,
  useGetLessonAgendaQuery,
} from "@/store/slices/lessons";
import DayCollections from "./DayCollections";
import { toTaipeiDateKey } from "@/lib/taipei-date";
import { Button } from "@/components/ui/button";
import { buildToday } from "@/features/today/today";
import RenewalNudge from "./RenewalNudge";
import PeriodShareSummary from "./PeriodShareSummary";
import { renewalCandidates } from "./periodSummary";
import { PeriodRecordFigures, PeriodRecordList, usePeriodRecord } from "./PeriodRecord";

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
 * 單堂紀錄（手機頁；電腦開在課程頁右側的 `PeriodRecordSheet`，內容一樣）。
 * 剛點完名（`?justSubmitted=1`）多一行「點名完成」和接著點名／回今天。
 */
const CheckPeriodSuccess = () => {
  const { id, periodId } = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  // Present only right after CheckPeriod/EditPeriod submit — distinguishes
  // that celebratory moment from browsing back to this same record later
  // (period list, unpaid bell, income calendar all link here plainly).
  const justSubmitted = searchParams.get("justSubmitted") === "1";
  const [shareOpen, setShareOpen] = useState(false);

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
  // 名冊也要等：不然「最近常來、這次沒來」晚一拍才跳出來。
  const loading = !record.loaded || !lesson || isRosterLoading;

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
        <span className="min-w-20" />
      </div>

      {/* 這頁不掛 BottomNav（見 BottomNav 的 HIDDEN_ON）。桌面置中——點名結果是逐列的清單，全寬拉開反而難讀。 */}
      <div className="mx-auto flex w-full max-w-md flex-col gap-5 px-5 pt-5 pb-10 lg:max-w-2xl lg:px-8">
        {justSubmitted && (
          <p className="flex items-center gap-2 text-[15px] font-semibold text-primary-900">
            <span className="grid size-6 place-items-center rounded-full bg-primary-100">
              <Check className="size-4" strokeWidth={3} />
            </span>
            點名完成
          </p>
        )}

        <div>
          {lesson && <p className="truncate text-[13px] text-ink-3">{lesson.name}</p>}
          {when ? (
            <h1 className="flex items-baseline gap-2.5 tabular-nums">
              <span className="text-[28px] font-bold leading-tight text-ink">{when.date}</span>
              <span className="text-[15px] text-ink-2">{when.time}</span>
            </h1>
          ) : (
            <Skeleton className="h-8 w-44" />
          )}
          <div className="mt-3">
            {loading ? <Skeleton className="h-12 w-52" /> : <PeriodRecordFigures data={record} />}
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
        ) : (
          <>
            <PeriodRecordList data={record} lesson={lesson} />

            <RenewalNudge
              candidates={renewalCandidates(record.records ?? [], record.isLatest)}
              danceLevelsOf={(studentId) => rosterStudents?.find((student) => student.id === studentId)?.danceLevels}
            />

            {period && <DayCollections date={toTaipeiDateKey(new Date(period.startTime))} />}

            <div className="flex flex-col gap-2.5">
              {period?.attendanceTakenAt && (
                <PeriodRecordActions editHref={editHref} onShare={() => setShareOpen(true)} />
              )}
              {justSubmitted && nextToday && (
                <Button asChild variant="secondary" size="lg" className="w-full">
                  <Link href={`/lessons/${nextToday.lesson.id}/periods/${nextToday.id}/check`}>
                    接著點名 · {format(new Date(nextToday.startTime), "HH:mm")} {nextToday.lesson.name}
                  </Link>
                </Button>
              )}
              {justSubmitted && (
                <Button asChild variant="ghost" size="lg" className="w-full">
                  <Link href="/today">回今天</Link>
                </Button>
              )}
            </div>

            {shareOpen && when && (
              <PeriodShareSummary
                lesson={lesson}
                when={`${when.date}${when.time}`}
                rows={record.shareRows}
                income={record.income}
                onClose={() => setShareOpen(false)}
              />
            )}
          </>
        )}
      </div>
    </>
  );
};

export default CheckPeriodSuccess;

