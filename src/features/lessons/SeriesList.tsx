"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { differenceInCalendarDays } from "date-fns";
import { BookOpenText, CalendarPlus, ChevronDown, Copy, MoreHorizontal, PencilLine, Trash } from "lucide-react";
import { toast } from "sonner";
import ConfirmDialog from "@/components/ConfirmDialog";
import Drawer from "@/components/Drawer";
import Field from "@/components/Field";
import Menu from "@/components/Menu";
import {
  useDeleteLessonGroupMutation,
  useRenameLessonGroupMutation,
} from "@/store/slices/lessonGroups";
import { Button } from "@/components/ui/button";
import DanceStyleDot from "@/components/DanceStyleDot";
import { danceStyleMeta } from "@/lib/danceStyleColors";
import { type LessonSummary, useCreatePeriodsMutation } from "@/store/slices/lessons";
import { stashLessonClone } from "./lessonClone";
import NextPeriodDrawer from "./NextPeriodDrawer";
import {
  scheduleSuggestion,
  sectionByWeekday,
  slotDateLabel,
  termProgress,
  termSummary,
  UNCLASSIFIED_KEY,
  type LessonSeries,
  type LocationSection,
  type SeriesTerm,
} from "./lessonSeries";

/**
 * 桌面的欄位：課種（兩行：名稱＋舞種標籤／老師·這一期）｜下一堂｜⋯。不放表頭，也不放
 * 幾位學生（2026-12 使用者回饋：不重要，一列擠太多欄反而看不懂）。手機收成名稱下面一行。
 */
const COLS = "lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,300px)_44px] lg:gap-6";

const day = (iso: string, now: Date) => {
  const date = new Date(iso);
  return format(date, date.getFullYear() === now.getFullYear() ? "MM/dd" : "yyyy/MM/dd");
};

const nextLabel = (lesson: LessonSummary, now: Date) => {
  if (lesson.nextSessionDate) return slotDateLabel(new Date(lesson.nextSessionDate));
  if (lesson.status === "finished") {
    return lesson.lastPeriodEnd ? `${day(lesson.lastPeriodEnd, now)} 結束` : "已結束";
  }
  return "還沒排";
};

const rangeLabel = (lesson: LessonSummary, now: Date) =>
  lesson.firstPeriodStart && lesson.lastPeriodEnd
    ? `${day(lesson.firstPeriodStart, now)} – ${day(lesson.lastPeriodEnd, now)}`
    : "還沒排時段";

const peopleLabel = (lesson: LessonSummary) => {
  const teachers = lesson.teachers.map((t) => t.name).join("、");
  const assistants = (lesson.assistants ?? []).map((t) => t.name).join("、");
  return [teachers, assistants && `小幫手 ${assistants}`].filter(Boolean).join(" · ");
};

/** 桌面第二行：「老師 丁丁、Charlene · 第 7 期，上了 2 / 5 堂」。 */
const detailLabel = (people: string, series: LessonSeries) =>
  [people && `老師 ${people}`, termSummary(series)].filter(Boolean).join(" · ");

/** 舞種標籤：一眼分出 Salsa／Bachata。 */
const StyleChip = ({ lesson }: { lesson: LessonSummary | null }) => {
  if (!lesson?.danceStyle) return null;
  const meta = danceStyleMeta(lesson.danceStyle);
  return (
    <span
      className="ml-2 hidden shrink-0 rounded-full px-2 py-0.5 align-[2px] text-xs font-medium lg:inline-block"
      style={meta.chip}
    >
      {meta.label}
    </span>
  );
};

/** 打開「排一堂」抽屜：`editing` = 改剛一鍵排好的那一堂。 */
export type ScheduleRequest = { lesson: LessonSummary; editing?: { startTime: Date; endTime: Date } };

/** 「未分類」（沒歸課種、已結束的課）攤開後的一門課。 */
const LooseLessonRow = ({ lesson, now }: { lesson: LessonSummary; now: Date }) => (
  <li>
    <Link
      href={`/lessons/${lesson.id}`}
      className={`flex min-h-12 items-center gap-3 border-t border-line py-2 pl-5 pr-2 text-[13px] text-ink-2 hover:bg-primary-50 lg:pl-0 ${COLS}`}
    >
      <span className="min-w-0 flex-1 lg:pl-5">
        <span className="font-semibold text-ink">{lesson.name}</span>
        <span className="block truncate text-xs text-neutral-600 lg:text-[13px] lg:text-ink-3">
          {rangeLabel(lesson, now)} · {termProgress(lesson)}
        </span>
      </span>
      <span className="shrink-0 font-medium text-neutral-600">已結束</span>
      <span aria-hidden="true" className="hidden lg:block" />
    </Link>
  </li>
);

const MENU_ITEM =
  "flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 text-left text-sm text-ink hover:bg-primary-50";

/**
 * 一個課種一列。整列點了進「這一列代表的那一期」；下一堂排好了就寫日期，
 * 持續開課沒排的話給一顆「＋ 排下一堂 · 12/11（五）19:30」，一按就排好（toast 上可以「改時間」）。
 * 其他動作（排別的日期、開新一期、歷屆各期、改名、刪除）都收在列尾的 ⋯。
 */
const SeriesRow = ({
  series,
  now,
  onSchedule,
}: {
  series: LessonSeries;
  now: Date;
  onSchedule: (request: ScheduleRequest) => void;
}) => {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLButtonElement>(null);
  const lead = series.lead?.lesson ?? null;
  const isUnclassified = series.key === UNCLASSIFIED_KEY;
  const panelId = `series-${series.key}`;
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [newName, setNewName] = useState(series.name);
  const [renameGroup, { isLoading: isRenaming }] = useRenameLessonGroupMutation();
  const [deleteGroup, { isLoading: isDeleting }] = useDeleteLessonGroupMutation();
  const [createPeriods, { isLoading: isScheduling }] = useCreatePeriodsMutation();

  const handleRename = async () => {
    const name = newName.trim();
    if (!name || series.groupId === null) return;
    try {
      await renameGroup({ id: series.groupId, name }).unwrap();
      setRenaming(false);
    } catch {
      toast.error("改名失敗，可能已經有同名的課種");
    }
  };
  const handleDelete = async () => {
    if (series.groupId === null) return;
    await deleteGroup(series.groupId);
    setDeleting(false);
  };

  const openNewTerm = () => {
    const source = series.terms[0]?.lesson;
    if (source) {
      stashLessonClone(source);
      router.push("/lessons/new");
    } else {
      router.push(`/lessons/new?groupId=${series.groupId}`);
    }
  };

  const running = series.active.length > 0;
  // 整列進哪裡：這一列代表的那一期；課種還沒有任何一期就進課種頁。「未分類」是攤開。
  const href = isUnclassified
    ? null
    : lead
      ? `/lessons/${lead.id}`
      : series.groupId !== null
        ? `/lessons/groups/${series.groupId}`
        : null;
  const nextToday =
    lead?.nextSessionDate && running && !isUnclassified
      ? differenceInCalendarDays(new Date(lead.nextSessionDate), now) === 0
      : false;
  const next = lead && !isUnclassified ? nextLabel(lead, now) : "";
  const people = lead && running ? peopleLabel(lead) : "";
  const suggestion = lead && running && !isUnclassified ? scheduleSuggestion(lead, now) : null;

  const quickSchedule = async () => {
    if (!lead || !suggestion) return;
    if (!suggestion.slot) {
      onSchedule({ lesson: lead });
      return;
    }
    const slot = suggestion.slot;
    try {
      await createPeriods({
        id: lead.id,
        periods: [{ startTime: slot.startTime.toISOString(), endTime: slot.endTime.toISOString() }],
      }).unwrap();
    } catch {
      toast.error("排課失敗，請再試一次");
      return;
    }
    toast.success(`已排「${lead.name}」${slotDateLabel(slot.startTime)}`, {
      action: { label: "改時間", onClick: () => onSchedule({ lesson: lead, editing: slot }) },
    });
  };

  const nextText = next
    ? nextToday
      ? `今天 ${format(new Date(lead!.nextSessionDate!), "HH:mm")}`
      : running
        ? next === "還沒排"
          ? "還沒排下一堂"
          : `下一堂 ${next}`
        : next
    : "";

  const scheduleButton = suggestion && (
    <button
      type="button"
      onClick={quickSchedule}
      disabled={isScheduling}
      className="relative z-10 flex min-h-10 max-w-full cursor-pointer items-center truncate rounded-[10px] border border-primary-300 bg-primary-50 px-3.5 text-sm font-semibold text-primary-800 hover:bg-primary-100 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary-300 disabled:opacity-60"
    >
      <span className="truncate">{suggestion.label}</span>
    </button>
  );
  const nextNode = scheduleButton || (
    <span className={nextToday ? "font-semibold text-primary-800" : ""}>{nextText}</span>
  );

  // ⋯ 裡的動作：以前「＋下一堂」與展開鈕底下的那些，一個都沒少。
  const otherRunning = series.active.filter((term) => term.lesson.id !== lead?.id);
  const latestNumber = series.terms[0]?.number ?? null;
  const canNewTerm = !isUnclassified;
  const canScheduleOther = Boolean(lead && running && !lead.endedAt);
  const hasMenu = canScheduleOther || canNewTerm || series.groupId !== null || otherRunning.length > 0;
  const menuAction = (action: () => void) => () => {
    setMenuOpen(false);
    action();
  };

  const titleClass =
    "block truncate text-base font-medium text-ink lg:text-[15px] after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-lg focus-visible:after:ring-[3px] focus-visible:after:ring-inset focus-visible:after:ring-primary-300";
  const title = (
    <>
      {series.name}
      <StyleChip lesson={lead} />
    </>
  );

  return (
    <li className="border-t border-line first:border-t-0">
      <div className={`relative -mx-3 flex min-h-16 items-start gap-3 rounded-xl px-3 py-3 hover:bg-primary-50 lg:min-h-16 lg:items-center lg:py-3 ${COLS}`}>
        <span className="flex min-w-0 flex-1 items-start gap-3 lg:items-center">
          <DanceStyleDot style={lead?.danceStyle} className="mt-2 lg:hidden" />
          <span className="min-w-0 flex-1">
            {/* 名稱是整列的連結（撐滿整列，見 after:inset-0）；列上的按鈕疊在它上面。 */}
            {href ? (
              <Link href={href} className={titleClass}>
                {title}
              </Link>
            ) : (
              <button
                type="button"
                aria-expanded={open}
                aria-controls={panelId}
                onClick={() => setOpen(!open)}
                className={`${titleClass} w-full cursor-pointer text-left`}
              >
                {title}
                <ChevronDown
                  aria-hidden="true"
                  className={`ml-1 inline size-4 text-ink-3 transition-transform ${open ? "rotate-180" : ""}`}
                />
              </button>
            )}
            {/* 手機只留一行：下一堂（或一顆文字樣式的「排下一堂」）。舞種、期別、人數、老師都在
                課程頁裡，列表上放了只是雜訊（2026-12 使用者回饋）。 */}
            {suggestion ? (
              <button
                type="button"
                onClick={quickSchedule}
                disabled={isScheduling}
                className="relative z-10 -my-1 flex min-h-9 max-w-full cursor-pointer items-center truncate text-[13px] font-semibold text-primary-800 hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary-300 disabled:opacity-60 lg:hidden"
              >
                <span className="truncate">{suggestion.label}</span>
              </button>
            ) : (
              nextText && <span className="block truncate text-[13px] text-ink-2 lg:hidden">{nextNode}</span>
            )}
            <span className="mt-0.5 hidden truncate text-[13px] text-ink-3 lg:block">
              {detailLabel(people, series)}
            </span>
          </span>
        </span>
        <span className="hidden min-w-0 truncate text-sm tabular-nums text-ink-2 lg:block">{nextNode}</span>
        <span className="relative z-10 -mt-1 -mr-2 shrink-0 lg:m-0 lg:justify-self-end">
          {hasMenu && (
            <>
              <Button
                ref={menuRef}
                variant="ghost"
                size="icon"
                aria-label={`「${series.name}」的更多動作`}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                onClick={() => setMenuOpen(!menuOpen)}
                className="text-ink-2"
              >
                <MoreHorizontal className="size-5" />
              </Button>
              <Menu
                open={menuOpen}
                anchorEl={menuRef.current}
                onClose={() => setMenuOpen(false)}
                placement="bottom-end"
                className="z-50 flex w-60 flex-col rounded-2xl bg-white p-1.5 shadow-[0_12px_40px_-12px_rgba(27,94,74,0.45)]"
              >
                <div role="menu" aria-label={`「${series.name}」的更多動作`} className="flex flex-col">
                  {canScheduleOther && lead && (
                    <button
                      type="button"
                      role="menuitem"
                      className={MENU_ITEM}
                      onClick={menuAction(() => onSchedule({ lesson: lead }))}
                    >
                      <CalendarPlus className="size-4 shrink-0" />
                      排其他日期的一堂…
                    </button>
                  )}
                  {canNewTerm && (
                    <button type="button" role="menuitem" className={MENU_ITEM} onClick={menuAction(openNewTerm)}>
                      <Copy className="size-4 shrink-0" />
                      <span className="flex-1">開新一期</span>
                      {latestNumber !== null && (
                        <span className="text-xs text-ink-3">目前第 {latestNumber} 期</span>
                      )}
                    </button>
                  )}
                  {otherRunning.map((term) => (
                    <Link
                      key={term.lesson.id}
                      role="menuitem"
                      href={`/lessons/${term.lesson.id}`}
                      className={MENU_ITEM}
                      onClick={() => setMenuOpen(false)}
                    >
                      <span className="size-4 shrink-0" aria-hidden="true" />
                      <span className="flex-1 truncate">
                        {term.number !== null ? `第 ${term.number} 期` : term.lesson.name}
                      </span>
                      <span className="text-xs text-primary-700">也在進行中</span>
                    </Link>
                  ))}
                  {series.groupId !== null && (
                    <>
                      <Link
                        role="menuitem"
                        href={`/lessons/groups/${series.groupId}`}
                        className={MENU_ITEM}
                        onClick={() => setMenuOpen(false)}
                      >
                        <BookOpenText className="size-4 shrink-0" />
                        <span className="flex-1">看歷屆各期</span>
                        <span className="text-xs text-ink-3">課種頁</span>
                      </Link>
                      <button
                        type="button"
                        role="menuitem"
                        className={MENU_ITEM}
                        onClick={menuAction(() => {
                          setNewName(series.name);
                          setRenaming(true);
                        })}
                      >
                        <PencilLine className="size-4 shrink-0" />
                        改名
                      </button>
                      {series.terms.length === 0 && (
                        <button
                          type="button"
                          role="menuitem"
                          className={`${MENU_ITEM} text-danger-700 hover:bg-danger-50`}
                          onClick={menuAction(() => setDeleting(true))}
                        >
                          <Trash className="size-4 shrink-0" />
                          刪除
                        </button>
                      )}
                    </>
                  )}
                </div>
              </Menu>
            </>
          )}
        </span>
      </div>

      {isUnclassified && open && (
        <ul id={panelId}>
          {series.terms.map((term: SeriesTerm) => (
            <LooseLessonRow key={term.lesson.id} lesson={term.lesson} now={now} />
          ))}
        </ul>
      )}

      {renaming && (
        <Drawer
          title="課種改名"
          open
          onClose={() => setRenaming(false)}
          onSubmit={handleRename}
          isLoading={isRenaming}
          disabled={!newName.trim()}
          submitText="儲存"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleRename();
            }}
          >
            <Field label="名稱" className="mb-4" value={newName} onChange={(e) => setNewName(e.target.value)} />
          </form>
        </Drawer>
      )}
      <ConfirmDialog
        open={deleting}
        title={`刪除「${series.name}」？`}
        message="這個課種底下沒有任何課，刪掉不影響其他資料。"
        confirmLabel="刪除"
        variant="danger"
        isLoading={isDeleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleting(false)}
      />
    </li>
  );
};

/**
 * 「所有課程」：一個課種一列（手機是一張卡）。整列點了進正在開的那一期；
 * 列尾 ⋯ 收著排別的日期、開新一期、歷屆各期、改名。「未分類」（沒歸課種的舊課）點了攤開。
 * 手機與桌面同一棵樹——手機把後面幾欄收成名稱下面的兩行摘要。
 */
const SeriesList = ({
  series,
  now,
  sections,
  byWeekday = false,
}: {
  series: LessonSeries[];
  now: Date;
  /** 「開課中」依分部分區（`sectionByLocation`）；不傳就是一整張表。 */
  sections?: LocationSection[];
  /** 再依星期分組（週二、週四、週日…），「開課中」用。 */
  byWeekday?: boolean;
}) => {
  const [scheduling, setScheduling] = useState<ScheduleRequest | null>(null);
  const drawer = scheduling && (
    <NextPeriodDrawer
      key={`${scheduling.lesson.id}-${scheduling.editing?.startTime.getTime() ?? "new"}`}
      lesson={scheduling.lesson}
      editing={scheduling.editing}
      onClose={() => setScheduling(null)}
    />
  );
  if (sections) {
    return (
      <div className="flex flex-col gap-6">
        {sections.map((section) => (
          <section key={section.location?.id ?? "none"} className="flex flex-col">
            <h3 className="text-[15px] font-semibold text-ink">{section.location?.name ?? "未設分部"}</h3>
            <SeriesTable series={section.series} now={now} onSchedule={setScheduling} byWeekday={byWeekday} />
          </section>
        ))}
        {drawer}
      </div>
    );
  }
  return (
    <>
      <SeriesTable series={series} now={now} onSchedule={setScheduling} byWeekday={byWeekday} />
      {drawer}
    </>
  );
};

const SeriesTable = ({
  series,
  now,
  onSchedule,
  byWeekday,
}: {
  series: LessonSeries[];
  now: Date;
  onSchedule: (request: ScheduleRequest) => void;
  byWeekday?: boolean;
}) => {
  const rows = (items: LessonSeries[]) => (
    <ul>
      {items.map((item) => (
        <SeriesRow key={item.key} series={item} now={now} onSchedule={onSchedule} />
      ))}
    </ul>
  );
  if (!byWeekday) return rows(series);
  return (
    <div className="flex flex-col">
      {sectionByWeekday(series).map((day) => (
        <div key={day.weekday ?? "none"} className="mt-6 flex flex-col first:mt-2">
          <h4 className="border-b border-line pb-1.5 text-xs font-semibold tracking-wide text-ink-3">{day.label}</h4>
          {rows(day.series)}
        </div>
      ))}
    </div>
  );
};

export default SeriesList;
