import InfoTip from "@/components/InfoTip";
import { useState, type ReactNode } from "react";
import { ChevronRight, Plus } from "lucide-react";
import { Student } from "@/store/slices/students";
import type { RowTag } from "@/hooks/attendanceFlow";
import {
  cardOptionsOf,
  currentCardId,
  moreRowLabel,
  pickableCardLine,
  type AttendanceGroups,
  type PayChoice,
} from "@/hooks/attendanceRows";
import type { DropInOption } from "@/lib/dropInOptions";
import type { CardPreview } from "@/service/attendancePreview";
import type { Regularity } from "@/domains/attendance/rosterInsights";
import { Button } from "@/components/ui/button";
import EmptyState from "@/components/EmptyState";
import StudentOption, { ATTENDANCE_ROWS, type RowDisplayTag } from "./StudentOption";
import BuyCardDrawer from "../BuyCardDrawer";

/**
 * 點名名單（2026-12 改版）：「學生自己簽到的」→「預計會來」→「常來的」→ 收起來的一列
 * 「很久沒來 N 人 · 教室其他學生 M 人 ›」。搜尋時全部攤開（只列符合的）；
 * 上面兩組都沒有人（第一堂）時直接攤開；一進來就勾著的人（自助簽到…）在收起來那段時也攤開。
 */
const StudentSelectList = ({
  groups,
  rosterIds,
  selectedIds,
  initialSelectedIds = [],
  keyword,
  rowTags,
  cardLines,
  cardPreviews,
  cardChoices,
  onChooseCard,
  dropInOptions,
  payChoices,
  onChoosePay,
  rosterPresence,
  selfCheckInStudentIds = [],
  studentNotes,
  trialStudentIds = [],
  bookingNotes,
  selfBookedIds = [],
  onBookClick,
  onToggle,
  onSetMany,
  onCreateClick,
}: {
  groups: AttendanceGroups<Student>;
  rosterIds: number[];
  selectedIds: number[];
  /** 進頁時就勾著的人（既有紀錄）。 */
  initialSelectedIds?: number[];
  keyword: string;
  rowTags: Map<number, RowTag>;
  /** 學生 id → 「Hustle 8 堂 · 扣完剩 1 堂」（伺服器預覽）。 */
  cardLines: Map<number, string>;
  cardPreviews?: Record<number, CardPreview>;
  cardChoices: Map<number, number>;
  onChooseCard: (studentId: number, studentCardId: number) => void;
  /** 這堂課的單堂方案（沒開放是 []）——勾了沒卡的人「怎麼付？」用。 */
  dropInOptions: DropInOption[];
  payChoices: Map<number, PayChoice>;
  onChoosePay: (studentId: number, choice: PayChoice | undefined) => void;
  rosterPresence: Map<number, { presence: boolean[]; regularity: Regularity }>;
  selfCheckInStudentIds?: number[];
  studentNotes?: Map<number, string>;
  trialStudentIds?: number[];
  bookingNotes?: Map<number, string | null>;
  /** 自己在 LINE／App 按「我會去」的人。 */
  selfBookedIds?: number[];
  /** 「＋ 預計會來」（只在還沒點名的堂）。 */
  onBookClick?: () => void;
  onToggle: (studentId: number) => void;
  onSetMany: (studentIds: number[], checked: boolean) => void;
  onCreateClick: () => void;
}) => {
  const { selfChecked, booked, recent, lapsed, others } = groups;
  const isSearching = keyword.trim().length > 0;
  const selected = new Set(selectedIds);
  const roster = new Set(rosterIds);
  const [moreOpen, setMoreOpen] = useState(() => {
    const initial = new Set(initialSelectedIds);
    return [...lapsed, ...others].some((student) => initial.has(student.id));
  });
  /** 換卡清單打開的列。 */
  const [openPickers, setOpenPickers] = useState<Set<number>>(new Set());
  const setPickerOpen = (studentId: number, open: boolean) =>
    setOpenPickers((prev) => {
      const next = new Set(prev);
      if (open) next.add(studentId);
      else next.delete(studentId);
      return next;
    });

  if (isSearching && selfChecked.length + booked.length + recent.length + lapsed.length + others.length === 0) {
    const name = keyword.trim();
    return (
      <EmptyState
        kind="filtered"
        title={`沒有「${name}」`}
        action={
          <Button variant="secondary" size="sm" onClick={onCreateClick}>
            新增「{name}」為學生
          </Button>
        }
      />
    );
  }

  // 勾 choose 的列（好幾張卡、引擎不替老師決定）時，當場展開讓老師選；取消勾就收起來。
  const toggle = (studentId: number) => {
    const willCheck = !selected.has(studentId);
    const preview = cardPreviews?.[studentId];
    if (!willCheck) setPickerOpen(studentId, false);
    else if (preview?.kind === "choose" && currentCardId(preview, cardChoices.get(studentId)) === null)
      setPickerOpen(studentId, true);
    onToggle(studentId);
  };

  const renderRow = (student: Student, showCardInfo: boolean) => {
    const isChecked = selected.has(student.id);
    const isRoster = roster.has(student.id);
    // 名冊外的人多半沒有這堂課能用的卡，整串「沒卡」只是雜訊——勾了才標。
    const withCard = showCardInfo || isChecked;
    const preview = withCard ? cardPreviews?.[student.id] : undefined;
    const choice = cardChoices.get(student.id);
    const options = cardOptionsOf(preview);
    const pickLine = pickableCardLine(preview, choice);
    const cardLine = withCard ? (pickLine ?? cardLines.get(student.id)) : undefined;
    const problem = withCard ? rowTags.get(student.id) : undefined;
    // 有好幾張卡的人，第二行已經寫「用 #A0414 … 換一張」，不再多一個「N 張卡」標籤。
    const tag: RowDisplayTag | undefined = problem;
    // 勾了卻沒卡：當場決定怎麼付（買卡的話，買完引擎會自己挑到那張）。
    const needsPay = isChecked && problem?.tone === "warning" && !cardLine;
    return (
      <StudentOption
        key={student.id}
        student={student}
        isChecked={isChecked}
        onClick={() => toggle(student.id)}
        isFirstTime={!isRoster && isChecked}
        isSelfCheckIn={selfCheckInStudentIds.includes(student.id)}
        studentNote={studentNotes?.get(student.id)}
        isTrial={trialStudentIds.includes(student.id)}
        bookingNote={bookingNotes?.get(student.id)}
        isSelfBooked={selfBookedIds.includes(student.id)}
        tag={tag}
        cardLine={cardLine}
        presence={rosterPresence.get(student.id)?.presence}
        picker={
          options.length > 0
            ? {
                options,
                selectedId: currentCardId(preview, choice),
                open: openPickers.has(student.id),
                onLineClick: () => {
                  if (!isChecked) {
                    onToggle(student.id);
                    setPickerOpen(student.id, true);
                  } else setPickerOpen(student.id, !openPickers.has(student.id));
                },
                onPick: (studentCardId) => {
                  onChooseCard(student.id, studentCardId);
                  setPickerOpen(student.id, false);
                },
              }
            : undefined
        }
        pay={
          needsPay
            ? {
                dropInOptions,
                choice: payChoices.get(student.id),
                onChoose: (choice) => onChoosePay(student.id, choice),
                buy: (
                  <BuyCardDrawer
                    student={student}
                    trigger={(open) => (
                      <button
                        type="button"
                        onClick={open}
                        className="min-h-11 shrink-0 cursor-pointer rounded-xl bg-primary-900 px-3.5 text-sm font-semibold text-white outline-none hover:bg-primary-800 focus-visible:ring-[3px] focus-visible:ring-primary-300"
                      >
                        賣他一張卡
                      </button>
                    )}
                  />
                ),
              }
            : undefined
        }
      />
    );
  };

  const header = (title: string, count: number | null, right?: ReactNode, tip?: ReactNode) => (
    <div className="flex min-h-10 items-end justify-between px-5 pt-3 pb-1.5">
      <div className="flex items-center gap-0.5">
        <h2 className="text-[13px] font-semibold text-neutral-600">
          {title}
          {count !== null && <span className="font-medium text-neutral-500"> {count}</span>}
        </h2>
        {tip}
      </div>
      {right}
    </div>
  );

  const allRecentChecked = recent.length > 0 && recent.every((student) => selected.has(student.id));
  const showBooked = booked.length > 0 || (onBookClick && !isSearching);
  const hasMore = lapsed.length + others.length > 0;
  // 上面沒有人可勾（這門課還沒有人來過）時，收起來就什麼都看不到——直接攤開。
  const moreExpanded =
    isSearching || (selfChecked.length === 0 && booked.length === 0 && recent.length === 0) || moreOpen;
  const othersTitle = roster.size > 0 ? "教室其他學生" : "學生";

  return (
    <div className="-mx-5 flex flex-col border-b border-neutral-100">
      {selfChecked.length > 0 && (
        <section>
          {header(
            "學生自己簽到的",
            selfChecked.length,
            <span className="pb-1.5 text-[13px] text-neutral-500">已幫你勾好</span>
          )}
          <div className={ATTENDANCE_ROWS}>{selfChecked.map((student) => renderRow(student, true))}</div>
        </section>
      )}
      {showBooked && (
        <section>
          {header(
            "預計會來",
            booked.length,
            onBookClick && (
              <Button variant="ghost" size="sm" className="-mr-2 font-bold text-primary-900" onClick={onBookClick}>
                <Plus className="size-4" />
                預計會來
              </Button>
            )
          )}
          <div className={ATTENDANCE_ROWS}>{booked.map((student) => renderRow(student, true))}</div>
        </section>
      )}
      {recent.length > 0 && (
        <section>
          {header(
            "常來的",
            recent.length,
            <Button
              variant="ghost"
              size="sm"
              className="-mr-2 font-bold text-primary-900"
              onClick={() =>
                onSetMany(
                  recent.map((student) => student.id),
                  !allRecentChecked
                )
              }
            >
              {allRecentChecked ? "全不選" : "全選"}
            </Button>,
            <InfoTip label="出席點點說明" className="-my-1.5">
              名字右邊的點點是這門課最近幾堂有沒有來，由舊到新：實心是有來，空心是沒來。
            </InfoTip>
          )}
          <div className={ATTENDANCE_ROWS}>{recent.map((student) => renderRow(student, true))}</div>
        </section>
      )}
      {hasMore && !moreExpanded && (
        <button
          type="button"
          aria-expanded={false}
          onClick={() => setMoreOpen(true)}
          className="flex min-h-12 cursor-pointer items-center gap-1 border-t border-neutral-100 px-5 py-3 text-left text-sm font-medium text-primary-900 hover:bg-neutral-50"
        >
          {moreRowLabel(lapsed.length, others.length)}
          <ChevronRight aria-hidden="true" className="size-4" />
        </button>
      )}
      {hasMore && moreExpanded && (
        <>
          {lapsed.length > 0 && (
            <section>
              {header("很久沒來", lapsed.length)}
              <div className={ATTENDANCE_ROWS}>{lapsed.map((student) => renderRow(student, true))}</div>
            </section>
          )}
          {others.length > 0 && (
            <section>
              {header(othersTitle, others.length)}
              <div className={ATTENDANCE_ROWS}>{others.map((student) => renderRow(student, false))}</div>
            </section>
          )}
          {moreOpen && !isSearching && selfChecked.length + booked.length + recent.length > 0 && (
            <button
              type="button"
              aria-expanded
              onClick={() => setMoreOpen(false)}
              className="flex min-h-12 cursor-pointer items-center gap-1 border-t border-neutral-100 px-5 py-3 text-left text-sm text-neutral-600 hover:bg-neutral-50"
            >
              收起來
              <ChevronRight aria-hidden="true" className="size-4 -rotate-90" />
            </button>
          )}
        </>
      )}
    </div>
  );
};

export default StudentSelectList;
