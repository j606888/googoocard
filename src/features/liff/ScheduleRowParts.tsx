import { ExternalLink, MapPin } from "lucide-react";
import { danceStyleMeta } from "@/lib/danceStyleColors";
import type { DanceStyleSummary } from "@/lib/danceStyles";
import { cn } from "@/lib/utils";
import type { ScheduleRow } from "./scheduleRows";

export type StyleMap = Map<number, DanceStyleSummary>;

/**
 * 一列的標題。顏色只代表舞種：體驗課／Party／活動加舞種色的底，課是一般字，
 * 練習、公告、停課是淡字。
 */
export function RowTitle({ row, styles }: { row: ScheduleRow; styles: StyleMap }) {
  const highlighted = row.kind === "trial" || row.kind === "party" || row.kind === "event";
  return (
    <span
      className={cn(
        "min-w-0 break-words",
        row.kind === "lesson" && "font-medium text-ink",
        (row.kind === "practice" || row.kind === "notice") && "text-ink-2",
        row.kind === "closed" && "text-ink-3",
        highlighted && "-ml-2 rounded-lg px-2 font-semibold"
      )}
      style={highlighted ? danceStyleMeta(row.styleId ? styles.get(row.styleId) : null).chip : undefined}
    >
      {row.title}
    </span>
  );
}

export const MineTag = () => (
  <span className="shrink-0 rounded-full bg-primary-100 px-2 text-xs font-semibold leading-5 text-primary-900">我的課</span>
);

export function LocationName({ name }: { name: string }) {
  return (
    <span className="flex items-center gap-0.5">
      <MapPin className="size-3" aria-hidden />
      {name}
    </span>
  );
}

/** 「Zouk 初階 · 暘、又嘉 老師」 */
export function lessonDetail(row: ScheduleRow, styles: StyleMap): string {
  const p = row.period;
  if (!p) return "";
  const style = styles.get(p.danceStyleId)?.name;
  return [
    [style, p.levelLabel].filter(Boolean).join(" "),
    p.teacherNames.length > 0 ? `${p.teacherNames.join("、")} 老師` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function EventLink({ url }: { url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-11 items-center gap-1 text-[13px] font-semibold text-primary-800"
    >
      查看詳情
      <ExternalLink className="size-3.5" aria-hidden />
    </a>
  );
}
