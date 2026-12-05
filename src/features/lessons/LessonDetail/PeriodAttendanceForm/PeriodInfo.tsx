import { Period } from "@/store/slices/lessons";
import { TriangleAlert } from "lucide-react";
import { format, isToday } from "date-fns";

/**
 * 「這是 11/13 的課，不是今天」。手機的新頁首只寫日期，這一行要另外放——
 * 點名寫到錯的日期已經在 production 發生兩次（docs/roadmap.md P2-2）。今天的課不出現。
 */
export const NotTodayWarning = ({ period, className = "" }: { period: Period; className?: string }) =>
  isToday(new Date(period.startTime)) ? null : (
    <div className={`flex items-start gap-2 px-1 text-sm font-semibold text-warning-950 ${className}`}>
      <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5 text-warning-700" />
      <span>{`這是 ${format(new Date(period.startTime), "M/d")} 的課，不是今天`}</span>
    </div>
  );
