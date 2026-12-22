"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { type Lesson, type LessonStudent } from "@/store/slices/lessons";
import SideSheet, { SideSheetTitle } from "@/components/SideSheet";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toTaipeiDateKey } from "@/lib/taipei-date";
import DayCollections from "./CheckPeriodSuccess/DayCollections";
import CheckoutDues from "./CheckPeriodSuccess/CheckoutDues";
import { duesOf } from "./CheckPeriodSuccess/periodSummary";
import PeriodShareSummary from "./CheckPeriodSuccess/PeriodShareSummary";
import { PeriodRecordFigures, PeriodRecordList, usePeriodRecord } from "./CheckPeriodSuccess/PeriodRecord";
import {
  PeriodPager,
  PeriodRecordActions,
  periodWhen,
  usePeriodPager,
} from "./CheckPeriodSuccess";

/**
 * 桌面版：已點名時段的紀錄，開在課程頁右側，名單留在原地。內容跟手機的單堂紀錄頁一樣
 * （`PeriodRecord`）：兩個大數字、來的人、「最近常來、這次沒來」、這天現場收的錢（收合）、
 * 頁尾「修改這堂點名」＋收入明細。上一堂／下一堂只在「已點名」的時段之間移動。
 */
const PeriodRecordSheet = ({
  lesson,
  students,
  periodId,
  onSelect,
  onClose,
  onOpenStudent,
}: {
  lesson: Lesson;
  students: LessonStudent[];
  periodId: number | null;
  onSelect: (periodId: number) => void;
  onClose: () => void;
  onOpenStudent: (studentId: number) => void;
}) => {
  const [shareOpen, setShareOpen] = useState(false);
  const record = usePeriodRecord({ lesson, periodId, roster: students });
  const pager = usePeriodPager(lesson, periodId);
  const { period } = record;
  const when = period ? periodWhen(period) : null;

  return (
    <SideSheet open={periodId != null} onClose={onClose} className="w-[480px]">
      <div className="flex h-13 flex-none items-center justify-between border-b border-line pr-2.5 pl-2">
        <PeriodPager pager={pager} onSelect={onSelect} />
        <Button
          type="button"
          variant="ghost"
          size="iconSm"
          onClick={onClose}
          aria-label="關閉"
          title="關閉（Esc）"
          className="text-neutral-500"
        >
          <X className="w-5 h-5" />
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-5 pb-4">
        <SideSheetTitle className="flex items-baseline gap-2.5 tabular-nums">
          {when ? (
            <>
              <span className="text-[26px] font-bold leading-tight text-ink">{when.date}</span>
              <span className="text-[15px] font-normal text-ink-2">{when.time}</span>
            </>
          ) : (
            "點名紀錄"
          )}
        </SideSheetTitle>
        <div className="mt-3 mb-5">
          {record.loaded ? <PeriodRecordFigures data={record} /> : <Skeleton className="h-12 w-52" />}
        </div>

        {!record.loaded ? (
          <div className="flex flex-col gap-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <Skeleton key={index} className="h-9 w-full" />
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            <CheckoutDues dues={duesOf(record.records ?? [])} />
            <PeriodRecordList data={record} lesson={lesson} onOpenStudent={onOpenStudent} />
            {period && <DayCollections date={toTaipeiDateKey(new Date(period.startTime))} />}
          </div>
        )}
      </div>

      {period?.attendanceTakenAt && (
        <div className="flex-none border-t border-line px-6 py-3">
          <PeriodRecordActions
            editHref={`/lessons/${lesson.id}/periods/${period.id}/check-edit`}
            onShare={() => setShareOpen(true)}
          />
        </div>
      )}
      {shareOpen && when && (
        <PeriodShareSummary
          lesson={lesson}
          when={`${when.date}${when.time}`}
          rows={record.shareRows}
          income={record.income}
          onClose={() => setShareOpen(false)}
        />
      )}
    </SideSheet>
  );
};

export default PeriodRecordSheet;
