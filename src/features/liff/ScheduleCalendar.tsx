"use client";

import { ReactNode, useMemo, useState } from "react";
import EmptyState from "@/components/EmptyState";
import FilterChip from "@/components/FilterChip";
import LiffSkeleton from "@/features/liff/LiffSkeleton";
import ClassroomPicker from "@/features/liff/ClassroomPicker";
import { useLiffClassroomData, type ClassroomChoice } from "@/features/liff/useLiffClassroomData";
import PosterViewer from "@/features/scheduleEvents/PosterViewer";
import type { ScheduleEventPayload } from "@/lib/scheduleEvents";
import type { DanceStyleSummary } from "@/lib/danceStyles";
import { toTaipeiMonthKey } from "@/lib/taipei-date";
import ScheduleMonth from "./ScheduleMonth";
import { dateKeyOf, shiftMonth } from "./scheduleDates";
import { DEFAULT_CLASSROOM_PREFS, useSchedulePrefs } from "./schedulePrefs";
import type { StudentPlan } from "@/service/studentPlan";
import PlanButton from "./PlanButton";
import TermOfferButton, { type TermOffer } from "./TermOfferButton";
import { rowsByDay, type SchedulePeriod, type ScheduleRow } from "./scheduleRows";

type ScheduleResponse = {
  classroom: ClassroomChoice;
  month: string;
  classrooms: ClassroomChoice[];
  locations: { id: number; name: string }[];
  danceStyles: DanceStyleSummary[];
  myLessonIds: number[];
  termOffers: TermOffer[];
  periods: SchedulePeriod[];
  events: ScheduleEventPayload[];
  poster: { imageUrl: string; width: number | null; height: number | null } | null;
};

/**
 * LIFF「課表」：月曆，課和課表事件混在一起照時間排；可依舞種、分部、我的課（綁定的學生）篩選，
 * 篩選記在手機上（schedulePrefs.ts）。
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
  const { prefs, setClassroomPrefs } = useSchedulePrefs();
  const [month, setMonth] = useState(thisMonth);
  const [selected, setSelected] = useState<string>(todayKey);
  const [classroomId, setClassroomId] = useState<number | undefined>();
  const [viewingPoster, setViewingPoster] = useState(false);
  /** 剛按過的「我會去／請假」，蓋過載入時的狀態。 */
  const [planned, setPlanned] = useState<Map<string, StudentPlan>>(new Map());
  /** 報完整期要重抓：那門課後面幾堂都變成整期了。 */
  const [version, setVersion] = useState(0);

  const state = useLiffClassroomData<ScheduleResponse>("/api/liff/schedule", {
    idToken,
    studentId,
    classroomId,
    params: version > 0 ? { month, v: String(version) } : { month },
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

  // Right after switching month, `data` is still the previous one.
  const current = data?.month === month ? data : null;
  const source = current && {
    periods: current.periods,
    events: current.events,
    myLessonIds: current.myLessonIds,
    styleNames: new Map(current.danceStyles.map((s) => [s.id, s.name])),
  };
  const poster = current?.poster;

  // 報名整期只在那門課最近的一堂下面出現一次，不要每一堂都一顆。
  const offerAt = new Map<number, TermOffer>();
  for (const offer of studentId ? (current?.termOffers ?? []) : []) {
    const next = current?.periods.find((p) => p.lessonId === offer.lessonId && p.plan !== null);
    if (next) offerAt.set(next.id, offer);
  }
  const renderActions = (row: ScheduleRow) => {
    const period = row.period;
    if (!studentId || !period || period.plan === null) return null;
    const key = `${studentId}:${period.id}`;
    const offer = offerAt.get(period.id);
    return (
      <div className="mt-1.5 flex flex-wrap gap-2">
        <PlanButton
          key={key}
          idToken={idToken}
          studentId={studentId}
          periodId={period.id}
          plan={planned.get(key) ?? period.plan}
          onChange={(plan) => setPlanned((prev) => new Map(prev).set(key, plan))}
        />
        {offer && (
          <TermOfferButton
            idToken={idToken}
            studentId={studentId}
            offer={offer}
            onEnrolled={() => {
              setPlanned(new Map());
              setVersion((v) => v + 1);
            }}
          />
        )}
      </div>
    );
  };

  const goMonth = (n: number) => {
    const next = shiftMonth(month, n);
    setMonth(next);
    setSelected(next === thisMonth ? todayKey : `${next}-01`);
  };

  return (
    <>
      {header({ classroom: data?.classroom ?? null, classrooms: data?.classrooms ?? [], pickClassroom: setClassroomId })}

      {state.status === "pick" && <ClassroomPicker classrooms={state.classrooms} onPick={setClassroomId} />}
      {state.status === "none" && <EmptyState kind="inline" title="目前還沒有公開的課表。" />}
      {state.status === "error" && <p className="px-5 py-8 text-center text-sm text-neutral-500">載入失敗，請稍後再試。</p>}
      {state.status === "loading" && <LiffSkeleton />}

      {data && (
        <div className="flex flex-col bg-white pb-8">
          <div className="flex flex-col gap-2.5 px-5 pb-2 pt-3">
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

          {poster && (
            <div className="px-5 pt-1">
              <button
                type="button"
                onClick={() => setViewingPoster(true)}
                className="relative block w-full cursor-pointer overflow-hidden rounded-2xl border border-neutral-200"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- Cloudinary image */}
                <img src={poster.imageUrl} alt="" className="h-32 w-full object-cover object-top" />
                <span className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/70 to-transparent px-3.5 pb-2.5 pt-8 text-left text-white">
                  <span className="text-sm font-semibold">{Number(month.slice(5))} 月課表海報</span>
                  <span className="text-xs">點開看大圖</span>
                </span>
              </button>
            </div>
          )}

          <ScheduleMonth
            month={month}
            byDay={source ? rowsByDay(source, { styleId, locationId, mine }) : new Map()}
            selected={selected}
            todayKey={todayKey}
            styles={styles}
            locationNames={locationNames}
            onSelect={setSelected}
            onMonth={goMonth}
            renderActions={renderActions}
          />

          {poster && viewingPoster && (
            <PosterViewer
              src={poster.imageUrl}
              alt={`${Number(month.slice(5))} 月課表海報`}
              onClose={() => setViewingPoster(false)}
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
