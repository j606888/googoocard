"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatMoney } from "@/lib/money";
import { useGetTeacherPayQuery, type TeacherPay, type TeacherPayPeriod } from "@/store/slices/teachers";
import MonthSwitcher from "./MonthSwitcher";
import { shortMonthLabel } from "./format";

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

/** "2026-12-15" → "12/15（二）"（台北日期，不經過時區）。 */
function dayLabel(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${m}/${d}（${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}）`;
}

/** "19:30"（台北時間）。 */
function timeLabel(iso: string): string {
  return new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

/** 「5 人到（整期 7 人）」：整期報名的人比到的多，才寫出來（缺席的人也算錢）。 */
function headcount(p: TeacherPayPeriod): string {
  return p.termEnrolledCount > p.attendeeCount
    ? `${p.attendeeCount} 人到（整期 ${p.termEnrolledCount} 人）`
    : `${p.attendeeCount} 人到`;
}

/**
 * 老師細節頁「薪資」分頁（2026-12 使用者挑的 2A）：這個月一天一張單，每堂寫幾個人、
 * 這堂收入、怎麼分、他分到多少；「截圖用」把那天排成一張白底全螢幕，給老師／助教對帳。
 * 錢照課程「分潤」規則算（`src/service/teacherPay.ts`），只算已點名的堂。
 */
const TeacherPayTab = ({
  teacherId,
  teacherName,
  month,
  onMonthChange,
}: {
  teacherId: number;
  teacherName: string;
  month: string;
  onMonthChange: (month: string) => void;
}) => {
  const [shotDate, setShotDate] = useState<string | null>(null);
  // 點名會改數字，但點名的 mutation 不會 invalidate Teacher——每次打開都重抓。
  const { data, isError, refetch } = useGetTeacherPayQuery(
    { id: teacherId, month },
    { refetchOnMountOrArgChange: true }
  );
  const shotDay = data?.days.find((d) => d.date === shotDate);

  return (
    <div className="lg:max-w-[640px]">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <MonthSwitcher month={month} onChange={onMonthChange} />
        {data && (
          <p className="text-right">
            <span className="block text-[13px] tabular-nums text-ink-3">
              {shortMonthLabel(month)}分到 · {data.periodCount} 堂
            </span>
            <span className="text-[28px] font-semibold leading-9 tabular-nums text-ink">
              ${formatMoney(data.total)}
            </span>
          </p>
        )}
      </div>

      {isError && !data ? (
        <p className="py-6 text-sm text-ink-3">
          讀取失敗。
          <Button variant="link" onClick={refetch} className="underline">
            再試一次
          </Button>
        </p>
      ) : !data ? (
        <PaySkeleton />
      ) : (
        <>
          {data.days.length === 0 ? (
            <p className="py-6 text-sm text-ink-3">這個月還沒有算到 {teacherName} 的堂。</p>
          ) : (
            <ul aria-label="每一天分到多少" className="mt-4 flex flex-col gap-3">
              {data.days.map((day) => (
                <li key={day.date} className="rounded-2xl bg-surface px-4 py-3.5">
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-semibold tabular-nums text-ink">{dayLabel(day.date)}</h3>
                    <Button
                      variant="secondary"
                      size="sm"
                      aria-label={`${dayLabel(day.date)} 截圖用`}
                      onClick={() => setShotDate(day.date)}
                    >
                      截圖用
                    </Button>
                    <span className="ml-auto text-lg font-semibold tabular-nums text-ink">
                      ${formatMoney(day.total)}
                    </span>
                  </div>
                  <ul className="mt-1">
                    {day.periods.map((p) => (
                      <li key={p.periodId} className="mt-2.5 border-t border-line pt-2.5">
                        <p className="text-[15px] font-medium text-ink">
                          <Link href={`/lessons/${p.lessonId}`} className="hover:underline">
                            {p.lessonName}
                          </Link>{" "}
                          <span className="text-[13px] font-normal tabular-nums text-ink-3">
                            {[timeLabel(p.startTime), p.location?.name].filter(Boolean).join(" · ")}
                          </span>
                        </p>
                        <p className="mt-0.5 text-[13px] tabular-nums text-ink-2">
                          {headcount(p)} · 這堂收入 ${formatMoney(p.income)}
                        </p>
                        <div className="mt-1 flex items-baseline justify-between gap-3 text-sm">
                          <span className="text-ink-3">{p.formulas.join("、")}</span>
                          <b className="font-semibold tabular-nums text-ink">${formatMoney(p.amount)}</b>
                        </div>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
          <UnsplitNote lessons={data.unsplitLessons} name={teacherName} />
        </>
      )}

      {shotDay && (
        <PayShot name={teacherName} day={shotDay} onClose={() => setShotDate(null)} />
      )}
    </div>
  );
};

/** 他這個月上過、卻沒算到他的課——提醒去課程頁設分潤，不猜數字。 */
const UnsplitNote = ({ lessons, name }: { lessons: TeacherPay["unsplitLessons"]; name: string }) => {
  if (lessons.length === 0) return null;
  return (
    <div className="mt-5 text-[13px] leading-6 text-ink-3">
      <p>這些課這個月有上，但沒算進來：</p>
      <ul>
        {lessons.map((lesson) => (
          <li key={lesson.id}>
            <Link href={`/lessons/${lesson.id}`} className="font-medium text-primary-800 hover:underline">
              {lesson.name}
            </Link>
            {lesson.hasSplit ? `：分潤裡沒有 ${name}` : "：還沒設分潤"}
          </li>
        ))}
      </ul>
    </div>
  );
};

/**
 * 一天的明細排成一張截圖截得完的樣子：白底全螢幕、沒有按鈕列，只有右上角關閉。
 * 跟點名結果頁的「收入明細（截圖用）」同一個做法（PeriodShareSummary）。
 */
const PayShot = ({
  name,
  day,
  onClose,
}: {
  name: string;
  day: TeacherPay["days"][number];
  onClose: () => void;
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const locations = [...new Set(day.periods.flatMap((p) => (p.location ? [p.location.name] : [])))];
  return (
    <div role="dialog" aria-modal="true" aria-label="這天的薪資明細" className="fixed inset-0 z-50 overflow-y-auto bg-white">
      <div className="mx-auto flex w-full max-w-md flex-col px-5 pt-3 pb-8">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 pt-1.5">
            <h2 className="truncate text-lg font-bold text-ink">
              {name} · {dayLabel(day.date)}
            </h2>
            <p className="text-[13px] tabular-nums text-ink-3">
              {[locations.join("、"), `${day.periods.length} 堂`].filter(Boolean).join(" · ")}
            </p>
          </div>
          <button
            type="button"
            aria-label="關閉"
            onClick={onClose}
            className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-ink-3 hover:bg-neutral-100"
          >
            <X className="size-5" />
          </button>
        </div>

        <ul className="mt-3 border-t border-neutral-300 pt-1">
          {day.periods.map((p) => (
            <li key={p.periodId} className="py-1.5">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="truncate font-medium text-ink">{p.lessonName}</span>
                <span className="shrink-0 tabular-nums text-ink-3">{timeLabel(p.startTime)}</span>
              </div>
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="min-w-0 text-[13px] tabular-nums text-ink-3">
                  {headcount(p)} · 收入 ${formatMoney(p.income)} · {p.formulas.join("、")}
                </span>
                <b className="shrink-0 font-semibold tabular-nums text-ink">${formatMoney(p.amount)}</b>
              </div>
            </li>
          ))}
        </ul>
        <div className="mt-2 flex items-baseline justify-between border-t border-neutral-300 pt-2.5 font-bold text-ink">
          <span>這天分到</span>
          <span className="text-xl tabular-nums">${formatMoney(day.total)}</span>
        </div>
      </div>
    </div>
  );
};

const PaySkeleton = () => (
  <ul className="mt-4 flex flex-col gap-3" aria-busy="true">
    {[0, 1].map((i) => (
      <li key={i} className={`rounded-2xl bg-surface px-4 py-4 ${i === 1 ? "opacity-50" : ""}`}>
        <Skeleton className="h-5 w-28" />
        <Skeleton className="mt-4 h-4 w-48" />
        <Skeleton className="mt-2 h-3 w-40" />
      </li>
    ))}
  </ul>
);

export default TeacherPayTab;
