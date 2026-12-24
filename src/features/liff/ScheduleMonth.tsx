"use client";

import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { danceStyleMeta } from "@/lib/danceStyleColors";
import { cn } from "@/lib/utils";
import { EventLink, LocationName, MineTag, RowTitle, lessonDetail, type StyleMap } from "./ScheduleRowParts";
import { dayLabel, monthGrid, monthLabel } from "./scheduleDates";
import { cellTags, type CellTag, type ScheduleRow } from "./scheduleRows";

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];
const MAX_TAGS = 3;

/**
 * 課表的「月曆」：格子裡直接寫字（舞種名／體驗／Party／停課），點日期在下面看當天照時間排的內容。
 */
export default function ScheduleMonth({
  month,
  byDay,
  selected,
  todayKey,
  styles,
  locationNames,
  onSelect,
  onMonth,
  renderActions,
}: {
  month: string;
  byDay: Map<string, ScheduleRow[]>;
  selected: string;
  todayKey: string;
  styles: StyleMap;
  locationNames: Map<number, string>;
  onSelect: (key: string) => void;
  onMonth: (delta: number) => void;
  /** 綁定的學生：每堂下面的「我會去／請假／報名整期」。 */
  renderActions?: (row: ScheduleRow) => ReactNode;
}) {
  const rows = byDay.get(selected) ?? [];
  // 「看下一堂」skips days that only have a 停課.
  const nextDay = [...byDay]
    .filter(([k, list]) => k.startsWith(month) && k > selected && k >= todayKey && list.some((r) => r.kind !== "closed"))
    .map(([k]) => k)
    .sort()[0];

  return (
    <>
      <div className="px-2 pt-1">
        <div className="flex h-12 items-center justify-between">
          <Button variant="ghost" size="icon" aria-label="上個月" onClick={() => onMonth(-1)}>
            <ChevronLeft />
          </Button>
          <h2 className="text-[17px] font-semibold text-ink">{monthLabel(month)}</h2>
          <Button variant="ghost" size="icon" aria-label="下個月" onClick={() => onMonth(1)}>
            <ChevronRight />
          </Button>
        </div>
        <div className="grid grid-cols-7 text-center text-[13px] leading-7 text-ink-3">
          {WEEKDAYS.map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {monthGrid(month).map((key, i) => {
            if (!key) return <span key={i} />;
            const dayRows = byDay.get(key) ?? [];
            const tags = cellTags(dayRows);
            const isSelected = key === selected;
            const isToday = key === todayKey;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onSelect(key)}
                aria-label={`${dayLabel(key)}，${dayRows.map((r) => r.title).join("、") || "沒有課"}`}
                aria-pressed={isSelected}
                className={cn(
                  "flex min-h-[70px] min-w-0 cursor-pointer flex-col items-center gap-0.5 rounded-[10px] px-px py-1",
                  isSelected && "bg-primary-100",
                  key < todayKey && "opacity-60"
                )}
              >
                <span
                  className={cn(
                    "flex size-[26px] items-center justify-center rounded-full text-[15px] tabular-nums",
                    isToday
                      ? "bg-primary-900 font-semibold text-white"
                      : isSelected
                        ? "font-semibold text-ink"
                        : dayRows.length > 0
                          ? "font-medium text-ink"
                          : "text-ink-3"
                  )}
                >
                  {Number(key.slice(8))}
                </span>
                {tags.slice(0, tags.length > MAX_TAGS ? MAX_TAGS - 1 : MAX_TAGS).map((t) => (
                  <CellTagText key={t.key} tag={t} styles={styles} />
                ))}
                {tags.length > MAX_TAGS && <span className="text-[11px] leading-[17px] text-ink-3">+{tags.length - MAX_TAGS + 1}</span>}
              </button>
            );
          })}
        </div>
      </div>

      <section aria-labelledby="schedule-day" className="mx-5 mt-3 border-t border-line pt-4">
        <h3 id="schedule-day" className="mb-1 text-lg font-semibold text-ink">
          {dayLabel(selected)}
          {selected === todayKey && "・今天"}
        </h3>
        <ul>
          {rows.map((row) => {
            const locationId = row.period?.location?.id ?? row.event?.locationId ?? null;
            const location = locationId ? locationNames.get(locationId) : null;
            const detail = lessonDetail(row, styles);
            return (
              <li key={row.key} className="flex gap-3 py-2">
                <span className="w-[100px] shrink-0 text-[15px] leading-6 tabular-nums text-ink-3">{row.time}</span>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-start gap-2 text-base leading-6">
                    <RowTitle row={row} styles={styles} />
                    {row.mine && <span className="pt-0.5"><MineTag /></span>}
                  </span>
                  {(detail || location) && (
                    <span className="flex flex-wrap gap-x-2 text-[13px] leading-5 text-ink-3">
                      {detail && <span>{detail}</span>}
                      {location && <LocationName name={location} />}
                    </span>
                  )}
                  {row.event?.note && <p className="whitespace-pre-line text-[13px] leading-5 text-ink-3">{row.event.note}</p>}
                  {row.event?.url && <EventLink url={row.event.url} />}
                  {renderActions?.(row)}
                </div>
              </li>
            );
          })}
        </ul>
        {rows.length === 0 && <p className="py-2 text-[15px] text-ink-3">這天沒有課</p>}
        {nextDay && rows.every((r) => r.kind === "closed") && (
          <Button variant="secondary" size="sm" className="mt-2" onClick={() => onSelect(nextDay)}>
            看下一堂：{dayLabel(nextDay)}
          </Button>
        )}
      </section>
    </>
  );
}

/** CJK counts double: 「Hustle」「Bachata」「騷莎舞」fit a 53px cell, longer names use the abbreviation. */
const fitsCell = (name: string) => [...name].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x2e80 ? 2 : 1), 0) <= 7;

function CellTagText({ tag, styles }: { tag: CellTag; styles: StyleMap }) {
  const meta = danceStyleMeta(tag.styleId ? styles.get(tag.styleId) : null);
  const closed = tag.kind === "closed";
  return (
    <span
      className={cn("max-w-full truncate rounded-[5px] px-1 text-[11px] leading-[17px]", closed ? "text-ink-3" : "font-semibold")}
      style={closed ? undefined : meta.chip}
    >
      {tag.word ?? (fitsCell(meta.label) ? meta.label : meta.abbr)}
    </span>
  );
}
