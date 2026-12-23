import Link from "next/link";
import { format } from "date-fns";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import DanceStyleDot from "@/components/DanceStyleDot";
import KiwiMascot from "@/components/KiwiMascot";
import { formatMoney } from "@/lib/money";
import type { AgendaRow } from "../lessons/useLessonAgenda";
import { heroBadge, prepParts, termProgressLabel } from "./today";

/**
 * 今天頁的主角：下一堂（或上課中還沒點名的那一堂）。不包卡片——時間放大當主角，
 * 整頁唯一的實心按鈕是「點名」（去框線改版，~/.claude/plans/quiet-redesign.md §3.1）。
 * 今天的課：點名（帶「N 人已簽到」）；別天的課：登記會來的人＋看這門課（盤點 A4）。
 */
const NextLessonHero = ({
  row,
  now,
  isToday,
  due,
  onBook,
}: {
  row: AgendaRow | null;
  now: Date;
  /** 只有今天的課才給點名——別天的課只帶去課程頁，免得點錯日期。 */
  isToday: boolean;
  /** 這堂還沒收的錢（老師、管理員才給；小幫手的今天頁不放金額）。 */
  due?: { amount: number; people: number } | null;
  /** 「登記會來的人」：開這一堂的預計會來。 */
  onBook: () => void;
}) => {
  if (!row) {
    return (
      <section className="flex items-center gap-4 border-b border-line pb-8 pt-2">
        <KiwiMascot pose="sleep" className="w-16 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-[17px] font-semibold text-ink">接下來沒有排課</p>
          <p className="text-[13px] text-ink-3">7 天內沒有要上的課。</p>
        </div>
        <Button asChild variant="text" size="sm">
          <Link href="/lessons">看課程</Link>
        </Button>
      </section>
    );
  }

  const { period } = row;
  const { lesson } = period;
  const taken = Boolean(period.attendanceTakenAt);
  const lessonHref = `/lessons/${lesson.id}`;
  const people = lesson.teachers.map((t) => t.name).join("、");
  // 這堂的準備：整期、預計會來、體驗、已簽到——進點名頁之前就知道會來多少人。
  const headcount = prepParts(period).join(" · ");
  const checkedIn = period.selfCheckInCount;

  return (
    <section
      aria-label="下一堂課"
      className="grid gap-5 border-b border-line pb-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end lg:gap-6 lg:pb-9"
    >
      <div className="min-w-0">
        <p className="text-[13px] font-semibold text-primary-800">{heroBadge(row, now)}</p>
        <p className="mt-2.5 text-[52px] font-semibold leading-none tracking-[-0.03em] tabular-nums text-ink lg:text-[56px]">
          {format(new Date(period.startTime), "HH:mm")}
          <span className="ml-1.5 text-[22px] font-medium tracking-normal text-ink-3 lg:text-2xl">
            – {format(new Date(period.endTime), "HH:mm")}
          </span>
        </p>
        <Link
          href={lessonHref}
          className="mt-3.5 flex items-center gap-2.5 text-[21px] font-semibold text-ink hover:text-primary-900 lg:text-[22px]"
        >
          <DanceStyleDot style={lesson.danceStyle} />
          <span className="truncate">{lesson.name}</span>
        </Link>
        <p className="mt-1 text-sm text-ink-2">
          {[termProgressLabel(period), lesson.location?.name].filter(Boolean).join(" · ")}
          {people && (
            <>
              <br className="lg:hidden" />
              <span className="hidden lg:inline"> · </span>
              老師 {people}
            </>
          )}
        </p>
        <p className="mt-1 text-[13px] text-ink-2">
          {headcount}
          {due && due.amount > 0 && (
            <>
              {" · "}
              <span className="font-semibold tabular-nums text-warning-800">
                ${formatMoney(due.amount)} · {due.people} 人下課要付
              </span>
            </>
          )}
        </p>
      </div>

      <div className="flex flex-col gap-1 lg:items-end">
        {taken ? (
          <Button asChild variant="text" size="md" className="-ml-2 self-start lg:ml-0 lg:self-end">
            <Link href={`${lessonHref}/periods/${period.id}/check-success`}>已點名 · 看結帳</Link>
          </Button>
        ) : isToday ? (
          <Button asChild size="lg" className="w-full text-base lg:w-auto lg:px-7">
            <Link href={`${lessonHref}/periods/${period.id}/check`}>
              <Check className="size-5" strokeWidth={2.6} />
              {checkedIn > 0 ? `點名（${checkedIn} 人已簽到）` : "開始點名"}
            </Link>
          </Button>
        ) : (
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="md" onClick={onBook}>
              登記會來的人
            </Button>
            <Button asChild variant="text" size="md">
              <Link href={lessonHref}>看這門課</Link>
            </Button>
          </div>
        )}
      </div>
    </section>
  );
};

export default NextLessonHero;
