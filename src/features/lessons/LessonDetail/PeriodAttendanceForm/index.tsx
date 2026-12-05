import { useMemo, useState } from "react";
import { useGetPeriodBookingsQuery, useGetPeriodTermQuery } from "@/store/slices/lessons";
import PeriodBookingDrawer from "../BookingRoster/PeriodBookingDrawer";
import TermAttendanceSection, { PreviousLeavesBanner } from "./TermAttendanceSection";
import { Button } from "@/components/ui/button";
import SubNavbar from "@/features/SubNavbar";
import { useParams } from "next/navigation";
import StudentSelectList from "./StudentSelectList";
import Searchbar from "./Searchbar";
import CreateStudent from "./CreateStudent";
import { NotTodayWarning } from "./PeriodInfo";
import AttendanceHeader from "./AttendanceHeader";
import PeriodAttendanceSkeleton from "./PeriodAttendanceSkeleton";
import { useAttendanceFlow } from "@/hooks/useAttendanceFlow";
import { checkedSummary, groupAttendanceRows } from "@/hooks/attendanceRows";

type PeriodAttendanceFormProps = {
  defaultSelectedIds?: number[];
  selfCheckInStudentIds?: number[];
  /** 學生 id → 自助簽到時留給老師的話。 */
  studentNotes?: Map<number, string>;
  /** 在課程頁體驗名單上登記、還沒上過的人——排在「預計會來」、第二行寫「體驗報名」，不預設勾選。 */
  trialStudentIds?: number[];
  /**
   * `leaveStudentIds` 只在這門課開了整期時才有：沒來的整期學生裡標「請假」的人。
   * `cardChoices`：老師在「這堂用哪張卡？」選的（學生 id 字串 → studentCardId），沒有就是 undefined。
   */
  onSubmit: (
    studentIds: number[],
    leaveStudentIds?: number[],
    cardChoices?: Record<string, number>
  ) => Promise<void>;
  submitLabel?: string;
  error?: string | null;
  isLoading?: boolean;
  /** 既有點名紀錄（預設勾選用）還在載入；載完前顯示骨架，勾選才不會晚一拍跳出來。 */
  isRecordsLoading?: boolean;
};

const PeriodAttendanceForm = ({
  defaultSelectedIds = [],
  selfCheckInStudentIds = [],
  studentNotes,
  trialStudentIds = [],
  onSubmit,
  submitLabel = "完成點名",
  error,
  isLoading,
  isRecordsLoading = false,
}: PeriodAttendanceFormProps) => {
  const { id, periodId } = useParams();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const {
    period,
    lesson,
    isLoading: isFlowLoading,
    attendStudentIds,
    selectedStudents,
    selectedIds,
    rosterStudents,
    otherStudents,
    rowTags,
    cardLines,
    cardPreviews,
    rosterPresence,
    cardChoices,
    chooseCard,
    cardChoicesToSubmit,
    progress,
    keyword,
    search,
    addStudent,
    toggleStudent,
    setMany,
  } = useAttendanceFlow({
    lessonId: id as string,
    periodId: Number(periodId),
    defaultSelectedIds,
  });

  // 整期：這堂涵蓋的整期學生（另成一區）、誰請假、上一堂誰請假。
  const { data: term } = useGetPeriodTermQuery({ id: Number(id), periodId: Number(periodId) });
  const enrolled = useMemo(() => (term?.offered ? term.enrolled : []), [term]);
  const enrolledIds = useMemo(() => new Set(enrolled.map((e) => e.student.id)), [enrolled]);
  const [leaveOverride, setLeaveOverride] = useState<Map<number, boolean>>(new Map());
  const leaveIds = useMemo(
    () =>
      new Set(
        enrolled
          .filter((e) => leaveOverride.get(e.student.id) ?? e.onLeave)
          .map((e) => e.student.id)
      ),
    [enrolled, leaveOverride]
  );
  const setLeave = (studentId: number, onLeave: boolean) =>
    setLeaveOverride((prev) => new Map(prev).set(studentId, onLeave));

  // 預計會來（老師事先登記的）：最上面一區，不預設勾選。整期的人在整期區。
  const { data: periodBookings } = useGetPeriodBookingsQuery({ id: Number(id), periodId: Number(periodId) });
  const bookingNotes = useMemo(
    () => new Map((periodBookings?.bookings ?? []).map((b) => [b.student.id, b.note])),
    [periodBookings]
  );
  const [isBookOpen, setIsBookOpen] = useState(false);

  if (isFlowLoading || isRecordsLoading || !period) {
    return (
      <div className="mx-auto w-full max-w-[560px]">
        <SubNavbar title={"點名"} backUrl={`/lessons/${id}`} />
        <PeriodAttendanceSkeleton />
      </div>
    );
  }

  const count = selectedStudents.length;
  const selected = new Set(selectedIds);

  const submit = () =>
    onSubmit(
      selectedIds,
      term?.offered ? [...leaveIds].filter((studentId) => !selected.has(studentId)) : undefined,
      cardChoicesToSubmit
    );
  // 整期的人全請假、沒人來也能送出（那堂一樣要點名定案，收入照算）。
  const canSubmit = count > 0 || enrolled.length > 0;

  // 勾了卻沒卡（不是整期）的人：底部「，Winnie 要收錢」。跟列上「沒卡 · 可以先點名再補」同一條規則。
  const needPayNames = selectedStudents
    .filter(
      (student) =>
        !enrolledIds.has(student.id) &&
        rowTags.get(student.id)?.tone === "warning" &&
        !cardLines.has(student.id)
    )
    .map((student) => student.name);

  // 預計會來 = 預約的人 ＋ 體驗名單上登記的人（整期的人在整期區）。都不預設勾選。
  const expectedIds = [...bookingNotes.keys(), ...trialStudentIds];
  const regularity = new Map([...rosterPresence].map(([studentId, r]) => [studentId, r.regularity]));
  const groups = groupAttendanceRows({
    students: [...rosterStudents, ...otherStudents],
    rosterIds: attendStudentIds,
    expectedIds,
    enrolledIds,
    regularity,
  });
  const canBook = !period.attendanceTakenAt;

  return (
    <>
      <div className="mx-auto w-full max-w-[560px]">
        <AttendanceHeader
          backUrl={`/lessons/${id}`}
          lessonName={lesson?.name ?? ""}
          period={period}
          arrived={progress.arrived}
          expected={progress.expected}
        />
        <div className="flex flex-col gap-3 px-5 pt-4 pb-32">
          <NotTodayWarning
            period={period}
            className="rounded-2xl border border-warning-300 bg-warning-50 px-4 py-3"
          />
          <PreviousLeavesBanner previous={term?.previousLeaves ?? null} />
          <Searchbar
            value={keyword}
            error={error || null}
            onSearch={search}
            onCreateClick={() => setIsCreateOpen(true)}
          />
          {term?.offered && enrolled.length > 0 && (
            <TermAttendanceSection
              term={term}
              selectedIds={selectedIds}
              leaveIds={leaveIds}
              selfCheckInStudentIds={selfCheckInStudentIds}
              studentNotes={studentNotes}
              keyword={keyword}
              onToggle={toggleStudent}
              onLeaveChange={setLeave}
            />
          )}
          <StudentSelectList
            groups={groups}
            rosterIds={attendStudentIds}
            selectedIds={selectedIds}
            initialSelectedIds={defaultSelectedIds}
            keyword={keyword}
            rowTags={rowTags}
            cardLines={cardLines}
            cardPreviews={cardPreviews}
            cardChoices={cardChoices}
            onChooseCard={chooseCard}
            rosterPresence={rosterPresence}
            bookingNotes={bookingNotes}
            onBookClick={canBook ? () => setIsBookOpen(true) : undefined}
            selfCheckInStudentIds={selfCheckInStudentIds}
            studentNotes={studentNotes}
            trialStudentIds={trialStudentIds}
            onToggle={toggleStudent}
            onSetMany={setMany}
            onCreateClick={() => setIsCreateOpen(true)}
          />
        </div>
      </div>
      {/* 點名頁不掛 BottomNav（見 BottomNav.tsx），動作列直接貼底、留安全區。
          桌面讓開側邊欄（app/(main)/layout.tsx 的 lg:w-64），內容跟名單同寬置中。 */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-neutral-200 bg-white lg:left-64">
        <div className="mx-auto flex max-w-[560px] items-center gap-3 px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <p className="min-w-0 flex-1 text-[13px] leading-snug text-neutral-600" aria-live="polite">
            {checkedSummary(count, needPayNames)}
          </p>
          <Button onClick={submit} disabled={!canSubmit} isLoading={isLoading} size="lg" className="shrink-0 px-6">
            {submitLabel}
          </Button>
        </div>
      </div>
      <CreateStudent
        open={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        defaultName={keyword}
        onCreate={(student) => {
          addStudent(student.id);
          search("");
        }}
      />
      {canBook && (
        <PeriodBookingDrawer
          lessonId={Number(id)}
          periodId={Number(periodId)}
          excludeIds={[...bookingNotes.keys(), ...enrolledIds]}
          open={isBookOpen}
          onClose={() => setIsBookOpen(false)}
        />
      )}
    </>
  );
};

export default PeriodAttendanceForm;
