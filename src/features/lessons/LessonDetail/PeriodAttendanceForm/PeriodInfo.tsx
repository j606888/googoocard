import { Period } from "@/store/slices/lessons";
import { TriangleAlert } from "lucide-react";
import { format, isToday } from "date-fns";

/**
 * 不是今天的課，名單上面多一行講清楚是哪一天。手機的新頁首只寫日期，這一行要另外放——
 * 點名寫到錯的日期已經在 production 發生兩次（docs/roadmap.md P2-2）。今天的課不出現。
 *
 * 只有「還沒到的課」用警告色：那才是點錯。修改點過的、補點過去的都是正常動作，
 * 用中性的一行——每次都跳黃色警告，真的點錯那次反而會被習慣性略過。
 */
export const NotTodayWarning = ({ period, now = new Date() }: { period: Period; now?: Date }) => {
  const start = new Date(period.startTime);
  if (isToday(start)) return null;
  const date = format(start, "M/d");
  if (start > now) {
    return (
      <div className="flex items-start gap-2 rounded-2xl border border-warning-300 bg-warning-50 px-4 py-3 text-sm font-semibold text-warning-950">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning-700" />
        <span>{`這是 ${date} 的課，還沒到`}</span>
      </div>
    );
  }
  return (
    <p className="rounded-2xl bg-neutral-100 px-4 py-3 text-sm font-semibold text-ink-2">
      {period.attendanceTakenAt ? `修改 ${date} 的點名` : `補 ${date} 的點名`}
    </p>
  );
};
