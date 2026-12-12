"use client";

import { ReactNode, useMemo, useState } from "react";
import EmptyState from "@/components/EmptyState";
import FilterChip from "@/components/FilterChip";
import SegmentedTabs from "@/components/SegmentedTabs";
import { Button } from "@/components/ui/button";
import LiffSkeleton from "@/features/liff/LiffSkeleton";
import ClassroomPicker from "@/features/liff/ClassroomPicker";
import { useLiffClassroomData, type ClassroomChoice } from "@/features/liff/useLiffClassroomData";
import PosterViewer from "@/features/scheduleEvents/PosterViewer";
import type { ScheduleEventPayload } from "@/lib/scheduleEvents";
import type { DanceStyleSummary } from "@/lib/danceStyles";
import { toTaipeiMonthKey } from "@/lib/taipei-date";
import ScheduleList from "./ScheduleList";
import ScheduleMonth from "./ScheduleMonth";
import { dateKeyOf, shiftMonth } from "./scheduleDates";
import { DEFAULT_CLASSROOM_PREFS, useSchedulePrefs } from "./schedulePrefs";
import { rowsByDay, scheduleDays, type SchedulePeriod } from "./scheduleRows";

type ScheduleResponse = {
  classroom: ClassroomChoice;
  /** The months covered, in order — `?month=` plus the next `months - 1`. */
  months: string[];
  classrooms: ClassroomChoice[];
  locations: { id: number; name: string }[];
  danceStyles: DanceStyleSummary[];
  myLessonIds: number[];
  periods: SchedulePeriod[];
  events: ScheduleEventPayload[];
  posters: { month: string; imageUrl: string; width: number | null; height: number | null }[];
};

/** 清單先列這個月和下個月，按一次「看 N 月」多一個月。伺服器最多給 6 個月。 */
const LIST_MONTHS = 2;
const MAX_LIST_MONTHS = 6;

/**
 * LIFF「課表」：「清單」（預設，接下來的日子一路往下列）和「月曆」兩種看法，課和課表事件混在一起
 * 照時間排；可依舞種、分部、我的課（綁定的學生）篩選。看法和篩選都記在手機上（schedulePrefs.ts）。
 * `header` 由頁面決定（學生：可切換教室的膠囊；訪客：公開教室）。
 */
export default function ScheduleCalendar({
  idToken,
  studentId,
  header,
}: {
  idToken: string;
  studentId?: number;
  header: (ctx: { classroom: ClassroomChoice | null; classrooms: ClassroomChoice[]; pickClassroom: (id: number) => void }) => ReactNode;
}) {
  const todayKey = dateKeyOf(new Date());
  const thisMonth = toTaipeiMonthKey(new Date());
  const { prefs, setView, setClassroomPrefs } = useSchedulePrefs();
  const [month, setMonth] = useState(thisMonth);
  const [selected, setSelected] = useState<string>(todayKey);
  const [listMonths, setListMonths] = useState(LIST_MONTHS);
  const [classroomId, setClassroomId] = useState<number | undefined>();
  const [posterMonth, setPosterMonth] = useState<string | null>(null);
  const isList = prefs.view === "list";

  const state = useLiffClassroomData<ScheduleResponse>("/api/liff/schedule", {
    idToken,
    studentId,
    classroomId,
    params: isList ? { month: thisMonth, months: String(listMonths) } : { month },
  });

  const data = state.status === "ready" ? state.data : null;
  const saved = (data && prefs.classrooms[data.classroom.id]) || DEFAULT_CLASSROOM_PREFS;
  const styleId = saved.style?.id ?? null;
  // A remembered 分部 that has since been archived would hide everything.
  const locationId = data?.locations.some((l) => l.id === saved.locationId) ? saved.locationId : null;
  const mine = !!studentId && saved.mine;
  const update = (patch: Parameters<typeof setClassroomPrefs>[1]) => data && setClassroomPrefs(data.classroom.id, patch);

  const styles = useMemo(() => new Map((data?.danceStyles ?? []).map((s) => [s.id, s])), [data]);
  const styleChips: { id: number; name: string }[] = [...styles.values()];
  if (saved.style && !styles.has(saved.style.id)) styleChips.push(saved.style);
  const locationNames = useMemo(
    () => new Map((data && data.locations.length > 1 ? data.locations : []).map((l) => [l.id, l.name])),
    [data]
  );

  // Right after switching view or month, `data` is still the previous range.
  const wanted = isList ? Array.from({ length: listMonths }, (_, i) => shiftMonth(thisMonth, i)) : [month];
  const months = wanted.filter((m) => data?.months.includes(m));
  const loadingRange = months[0] !== wanted[0];

  const source = data && {
    periods: data.periods,
    events: data.events,
    myLessonIds: data.myLessonIds,
    styleNames: new Map(data.danceStyles.map((s) => [s.id, s.name])),
  };
  const filter = { styleId, locationId, mine };

  const goMonth = (n: number) => {
    const next = shiftMonth(month, n);
    setMonth(next);
    setSelected(next === thisMonth ? todayKey : `${next}-01`);
  };
  const monthPoster = !isList ? data?.posters.find((p) => p.month === month) : undefined;
  const viewing = data?.posters.find((p) => p.month === posterMonth);

  return (
    <>
      {header({ classroom: data?.classroom ?? null, classrooms: data?.classrooms ?? [], pickClassroom: setClassroomId })}

      {state.status === "pick" && <ClassroomPicker classrooms={state.classrooms} onPick={setClassroomId} />}
      {state.status === "none" && <EmptyState kind="inline" title="目前還沒有公開的課表。" />}
      {state.status === "error" && <p className="px-5 py-8 text-center text-sm text-neutral-500">載入失敗，請稍後再試。</p>}
      {state.status === "loading" && <LiffSkeleton />}

      {data && source && (
        <div className="flex flex-col bg-white pb-8">
          <div className="flex flex-col gap-2.5 px-5 pb-2 pt-3">
            <SegmentedTabs
              variant="pill"
              fill
              ariaLabel="課表看法"
              value={prefs.view}
              onChange={setView}
              options={[
                { value: "list", label: "清單" },
                { value: "month", label: "月曆" },
              ]}
            />
            {(styleChips.length > 1 || studentId) && (
              <ChipRow>
                {styleChips.length > 1 && (
                  <>
                    <FilterChip active={styleId === null} onClick={() => update({ style: null })}>全部</FilterChip>
                    {styleChips.map((s) => (
                      <FilterChip key={s.id} active={styleId === s.id} onClick={() => update({ style: { id: s.id, name: s.name } })}>
                        {s.name}
                      </FilterChip>
                    ))}
                  </>
                )}
                {studentId && (
                  <>
                    {styleChips.length > 1 && <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-neutral-200" />}
                    <FilterChip active={mine} onClick={() => update({ mine: !mine })}>我的課</FilterChip>
                  </>
                )}
              </ChipRow>
            )}
            {data.locations.length > 1 && (
              <ChipRow>
                <FilterChip active={locationId === null} onClick={() => update({ locationId: null })}>全部分部</FilterChip>
                {data.locations.map((l) => (
                  <FilterChip key={l.id} active={locationId === l.id} onClick={() => update({ locationId: l.id })}>
                    {l.name}
                  </FilterChip>
                ))}
              </ChipRow>
            )}
          </div>

          {monthPoster && (
            <div className="px-5 pt-1">
              <button
                type="button"
                onClick={() => setPosterMonth(month)}
                className="relative block w-full cursor-pointer overflow-hidden rounded-2xl border border-neutral-200"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- Cloudinary image */}
                <img src={monthPoster.imageUrl} alt="" className="h-32 w-full object-cover object-top" />
                <span className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/70 to-transparent px-3.5 pb-2.5 pt-8 text-left text-white">
                  <span className="text-sm font-semibold">{Number(month.slice(5))} 月課表海報</span>
                  <span className="text-xs">點開看大圖</span>
                </span>
              </button>
            </div>
          )}

          {!isList ? (
            <ScheduleMonth
              month={month}
              byDay={loadingRange ? new Map() : rowsByDay(source, filter)}
              selected={selected}
              todayKey={todayKey}
              styles={styles}
              locationNames={locationNames}
              onSelect={setSelected}
              onMonth={goMonth}
            />
          ) : loadingRange ? (
            <LiffSkeleton />
          ) : (
            <>
              <ScheduleList
                months={months}
                days={scheduleDays(source, filter, todayKey, `${thisMonth}-01`)}
                todayKey={todayKey}
                styles={styles}
                locationNames={locationNames}
                posterMonths={data.posters.map((p) => p.month)}
                onViewPoster={setPosterMonth}
              />
              {listMonths < MAX_LIST_MONTHS && (
                <Button
                  variant="secondary"
                  className="mx-5 mt-2"
                  disabled={months.length < listMonths}
                  onClick={() => setListMonths(listMonths + 1)}
                >
                  看 {Number(shiftMonth(thisMonth, listMonths).slice(5))} 月
                </Button>
              )}
            </>
          )}

          {viewing && (
            <PosterViewer
              src={viewing.imageUrl}
              alt={`${Number(viewing.month.slice(5))} 月課表海報`}
              onClose={() => setPosterMonth(null)}
            />
          )}
        </div>
      )}
    </>
  );
}

function ChipRow({ children }: { children: ReactNode }) {
  return <div className="-mx-5 flex items-center gap-1.5 overflow-x-auto px-5">{children}</div>;
}
