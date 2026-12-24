"use client";

import { Lesson, useGetLessonsQuery } from "@/store/slices/lessons";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { format } from "date-fns";
import { ChevronRight, Plus } from "lucide-react";
import { toast } from "sonner";
import DropInPriceField, {
  type DropInPlans,
  buildDropInOptions,
  dropInPlansFrom,
  parseDropInPrice,
} from "@/features/lessons/newLesson/DropInPriceField";
import type { LessonKind } from "@/lib/lessonKind";
import TermPriceField, { type TermDraft, parseTermDraft, termDraftFrom } from "@/features/lessons/newLesson/TermPriceField";
import LessonGroupSelect from "@/features/lessons/newLesson/LessonGroupSelect";
import {
  ActionRow,
  CheckRow,
  GROUPED_PAGE_BG,
  GroupedRow,
  SegmentedControl,
} from "@/features/lessons/newLesson/grouped";
import { ToggleSwitch } from "@/features/lessons/newLesson/groupedFields";
import { termNumbers } from "@/features/lessons/termLabels";
import TeacherForm from "@/features/teachers/TeacherForm";
import TeacherAvatar from "@/features/teachers/TeacherAvatar";
import { useDanceStyles } from "@/hooks/useDanceStyles";
import { useLocations } from "@/hooks/useLocations";
import { useGetLessonGroupsQuery } from "@/store/slices/lessonGroups";
import { useGetTeachersQuery } from "@/store/slices/teachers";
import { DANCE_LEVELS, danceLevelLabel } from "@/lib/danceLevels";
import { MAX_DROP_IN_OPTIONS } from "@/lib/dropInOptions";
import { formatMoney } from "@/lib/money";
import { parseRevenueSplit } from "@/lib/revenueSplit";
import { assistantsFirst, canTeach } from "@/lib/teachers";
import { cn } from "@/lib/utils";
import ConfirmDialog from "@/components/ConfirmDialog";
import DeleteLessonDialog from "./DeleteLessonDialog";
import CardsBlock from "./CardsBlock";
import { FOCUS_RING, LinkButton, PickRow, SettingsGroup } from "./parts";
import DanceStyleDot from "@/components/DanceStyleDot";
import InfoTip from "@/components/InfoTip";
import { Button } from "@/components/ui/button";
import {
  useUpdateLessonMutation,
  useDeleteLessonMutation,
  useLazyGetLessonDeletionQuery,
  useEndLessonMutation,
  useReopenLessonMutation,
  useGetLessonEnrollmentsQuery,
} from "@/store/slices/lessons";
import { useRouter } from "next/navigation";

const validationErrors = {
  lessonName: "請輸入課名",
  teachers: "請至少選擇一位老師",
  cards: "請至少選擇一張課卡，或開單堂付費／報名整期",
  danceStyle: "請選擇舞種",
  dropInPrice: "請輸入單堂價",
  term: "整期價要填金額，堂數 1–52 堂",
};

type FormErrors = Partial<Record<keyof typeof validationErrors, string>>;

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

/**
 * 課程頁「設定」分頁（2026-12 改版，Apple 設定頁風：淡灰綠底上的白色群組）。
 *
 * 由上而下：
 * - 名稱：一個「課名」＋學生在 LINE 課表看到的樣子；課種（LessonGroup）退成課名下面一行小字，
 *   開錯了才去改。舞種＋階級併成一列（決定誰能用複習卡）。
 * - 學生怎麼付錢：單堂付費（放最前面、價錢直接看得到）→ 課卡 → 報名整期。
 * - 上課方式：型態、每次扣幾格、分部、老師、小幫手、分潤（分潤不再是分頁，點開在下面展開）。
 * - 結束這門課／刪除。
 *
 * 整頁一起存（一門課的設定互相牽動：不收課卡只有開了單堂付費或整期才成立），
 * 有變更時底下才浮出「取消／儲存」。電腦排兩欄：左邊名稱＋上課方式，右邊付錢。
 */
type Picker = "group" | "danceStyle" | "location" | "teachers" | "assistants" | "cards" | "split";

const sameIds = (a: number[], b: number[]) =>
  a.length === b.length && [...a].sort().join(",") === [...b].sort().join(",");

/** LINE 課表上這門課的時間：下一堂（沒有就最後一堂）的「週四 19:30」。 */
const slotOf = (periods: Lesson["periods"]) => {
  if (!periods || periods.length === 0) return null;
  const now = Date.now();
  const sorted = [...periods].sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
  const period = sorted.find((p) => new Date(p.startTime).getTime() >= now) ?? sorted[sorted.length - 1];
  const start = new Date(period.startTime);
  return `週${WEEKDAYS[start.getDay()]} ${format(start, "HH:mm")}`;
};

const SettingSection = ({
  lesson,
  onDirtyChange,
  revenueSplit,
}: {
  lesson: Lesson;
  /** Lets the parent ask before throwing unsaved edits away. */
  onDirtyChange?: (dirty: boolean) => void;
  /** 分潤面板（2026-12 起不是獨立分頁）：「上課方式」裡的「分潤」一列點開才顯示。 */
  revenueSplit?: ReactNode;
}) => {
  /** 哪一列的選項正攤開（一次一列）。 */
  const [picker, setPicker] = useState<Picker | null>(null);
  const pickerProps = (name: Picker) => ({
    open: picker === name,
    onOpenChange: (open: boolean) => setPicker(open ? name : null),
  });
  const rootRef = useRef<HTMLDivElement>(null);
  const splitRef = useRef<HTMLElement>(null);
  // 分潤面板在整個設定的下面（電腦是兩欄底下）——點開時捲過去。
  useEffect(() => {
    if (picker === "split") splitRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [picker]);
  const nameInputId = useId();

  const [lessonName, setLessonName] = useState(lesson.name);
  const [danceStyleId, setDanceStyleId] = useState<number | null>(lesson.danceStyleId);
  const { styles, byId } = useDanceStyles();
  const { all: allLocations, locations } = useLocations();
  const { data: groups } = useGetLessonGroupsQuery();
  const { data: teachers = [] } = useGetTeachersQuery();
  // 同課種的各期——算「第幾期」。跟課程頁頁首（useTermPage）同一個查詢，會共用快取。
  const { data: siblings } = useGetLessonsQuery(
    { tab: "all", sort: "nextSession", groupId: lesson.groupId },
    { skip: lesson.groupId === null }
  );
  const hasLevels = danceStyleId !== null && (byId.get(danceStyleId)?.hasLevels ?? false);
  const [level, setLevel] = useState<number>(lesson.level);
  const [selectedTeacherIds, setSelectedTeacherIds] = useState<number[]>(lesson.teachers.map((teacher) => teacher.id));
  const [selectedAssistantIds, setSelectedAssistantIds] = useState<number[]>(
    lesson.assistants.map((assistant) => assistant.id)
  );
  const [selectedCardIds, setSelectedCardIds] = useState<number[]>(lesson.cards.map((card) => card.id));
  const [groupId, setGroupId] = useState<number | null>(lesson.groupId);
  const [locationId, setLocationId] = useState<number | null>(lesson.location?.id ?? null);
  const [kind, setKind] = useState<LessonKind>(lesson.kind);
  const [sessionsPerAttendance, setSessionsPerAttendance] = useState<number>(
    lesson.sessionsPerAttendance
  );
  const [dropInEnabled, setDropInEnabled] = useState<boolean>(lesson.dropInPrice !== null);
  const [dropInAmount, setDropInAmount] = useState<string>(
    lesson.dropInPrice !== null ? String(lesson.dropInPrice) : ""
  );
  const [dropInPlans, setDropInPlans] = useState<DropInPlans>(() => dropInPlansFrom(lesson.dropInOptions));
  /** 單堂價平常是一排價錢小方塊，點了才換成編輯欄。 */
  const [dropInEditing, setDropInEditing] = useState(false);
  const [termDraft, setTermDraft] = useState<TermDraft>(() => termDraftFrom(lesson));
  const [teacherFormKey, setTeacherFormKey] = useState<number | null>(null);
  // 已有人報整期 → 整期價與堂數鎖住（伺服器 TERM_LOCKED）。
  const { data: enrollmentRoster } = useGetLessonEnrollmentsQuery(
    { id: lesson.id },
    { skip: lesson.termPrice == null || lesson.termSessions == null }
  );
  const enrolledCount = enrollmentRoster?.enrollments.length ?? 0;
  const [errors, setErrors] = useState<FormErrors>({});

  const [updateLesson, { isLoading }] = useUpdateLessonMutation();
  const [deleteLesson, { isLoading: isDeleting }] = useDeleteLessonMutation();
  const [checkDeletion, { data: deletionCheck, isFetching: isCheckingDeletion }] = useLazyGetLessonDeletionQuery();
  const [endLesson, { isLoading: isEnding }] = useEndLessonMutation();
  const [reopenLesson, { isLoading: isReopening }] = useReopenLessonMutation();
  const router = useRouter();
  const isEndedByHand = lesson.endedAt !== null;
  const [confirming, setConfirming] = useState<"end" | "delete" | null>(null);

  // Compared against the lesson as it is on the server, so a save that lands
  // (and refetches) clears it by itself.
  const isDirty = useMemo(() => {
    const savedDropIn = lesson.dropInPrice !== null ? String(lesson.dropInPrice) : "";
    return (
      lessonName !== lesson.name ||
      danceStyleId !== lesson.danceStyleId ||
      level !== lesson.level ||
      kind !== lesson.kind ||
      sessionsPerAttendance !== lesson.sessionsPerAttendance ||
      dropInEnabled !== (lesson.dropInPrice !== null) ||
      (dropInEnabled && dropInAmount !== savedDropIn) ||
      (dropInEnabled &&
        JSON.stringify(dropInPlans) !== JSON.stringify(dropInPlansFrom(lesson.dropInOptions))) ||
      !sameIds(selectedTeacherIds, lesson.teachers.map((t) => t.id)) ||
      !sameIds(selectedAssistantIds, lesson.assistants.map((a) => a.id)) ||
      !sameIds(selectedCardIds, lesson.cards.map((c) => c.id)) ||
      groupId !== lesson.groupId ||
      locationId !== (lesson.location?.id ?? null) ||
      JSON.stringify(termDraft) !== JSON.stringify(termDraftFrom(lesson))
    );
  }, [
    lesson, lessonName, danceStyleId, level, kind, sessionsPerAttendance, dropInEnabled,
    dropInAmount, dropInPlans, selectedTeacherIds, selectedAssistantIds, selectedCardIds, groupId,
    locationId, termDraft,
  ]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  const errorCount = Object.values(errors).filter(Boolean).length;

  const clearError = (key: keyof FormErrors) =>
    setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));

  const handleSubmit = async () => {
    const dropInPrice = parseDropInPrice(dropInEnabled, dropInAmount);
    const next = validateForm({
      lessonName,
      teachers: selectedTeacherIds,
      cards: selectedCardIds,
      danceStyleId,
      dropInEnabled,
      dropInPrice,
      termEnabled: termDraft.enabled && kind !== "ongoing",
    });
    const term = kind === "ongoing" ? { termPrice: null, termSessions: null, termSelfEnroll: false } : parseTermDraft(termDraft);
    if (term === undefined) next.term = validationErrors.term;
    const dropInOptions = buildDropInOptions(dropInEnabled, dropInAmount, dropInPlans);
    if (!next.dropInPrice && dropInOptions === undefined) {
      next.dropInPrice = "每個價格都要有名稱和金額，名稱不能重複";
    }
    setErrors(next);
    if (Object.keys(next).length > 0) {
      if (next.dropInPrice) setDropInEditing(true);
      if (next.danceStyle) setPicker("danceStyle");
      // 錯誤寫在那一組下面——捲到第一個，不然可能在畫面外。
      requestAnimationFrame(() =>
        rootRef.current?.querySelector('[role="alert"]')?.scrollIntoView({ block: "center", behavior: "smooth" })
      );
      return;
    }
    if (danceStyleId === null || dropInPrice === undefined || dropInOptions === undefined || term === undefined) return;
    try {
      await updateLesson({
        id: lesson.id,
        draftLesson: {
          lessonName, teacherIds: selectedTeacherIds, assistantIds: selectedAssistantIds,
          cardIds: selectedCardIds, danceStyleId,
          level, kind, sessionsPerAttendance, dropInPrice, dropInOptions, groupId, locationId,
          ...term,
        },
      }).unwrap();
    } catch (error) {
      const code = (error as { data?: { error?: string } })?.data?.error;
      toast.error(
        code === "TERM_SESSIONS_EXCEEDED"
          ? "已經排的時段比整期堂數多，先刪掉多的時段"
          : code === "TERM_LOCKED"
            ? "已經有人報整期，整期價和堂數不能改"
            : code === "TERM_REQUIRES_FIXED"
              ? "報整期的課要是「固定堂數」"
              : "儲存失敗，請再試一次"
      );
      return;
    }
    toast.success("已儲存");
    setPicker(null);
    setDropInEditing(false);
  };

  const handleCancel = () => {
    // 取消 = 回到已儲存的樣子。
    setLessonName(lesson.name);
    setDanceStyleId(lesson.danceStyleId);
    setLevel(lesson.level);
    setKind(lesson.kind);
    setSessionsPerAttendance(lesson.sessionsPerAttendance);
    setDropInEnabled(lesson.dropInPrice !== null);
    setDropInAmount(lesson.dropInPrice !== null ? String(lesson.dropInPrice) : "");
    setDropInPlans(dropInPlansFrom(lesson.dropInOptions));
    setDropInEditing(false);
    setTermDraft(termDraftFrom(lesson));
    setSelectedTeacherIds(lesson.teachers.map((t) => t.id));
    setSelectedAssistantIds(lesson.assistants.map((a) => a.id));
    setSelectedCardIds(lesson.cards.map((c) => c.id));
    setGroupId(lesson.groupId);
    setLocationId(lesson.location?.id ?? null);
    setErrors({});
    setPicker(null);
  };

  const handleEndToggle = async () => {
    try {
      if (isEndedByHand) await reopenLesson(lesson.id).unwrap();
      else await endLesson(lesson.id).unwrap();
    } catch {
      toast.error("操作失敗，請再試一次");
      return;
    }
    setConfirming(null);
    toast.success(isEndedByHand ? "已重新開課" : "課程已結束");
  };

  const handleDeleteClick = async () => {
    try {
      await checkDeletion(lesson.id).unwrap();
    } catch {
      toast.error("操作失敗，請再試一次");
      return;
    }
    setConfirming("delete");
  };

  const handleDelete = async () => {
    try {
      await deleteLesson(lesson.id).unwrap();
    } catch (error) {
      const code = (error as { data?: { code?: string } })?.data?.code;
      // 確認框開著的時候剛好有人簽到或報名：重新問一次，換成「還不能刪除」。
      if (code === "LESSON_IN_USE") await handleDeleteClick();
      else toast.error("刪除失敗，請再試一次");
      return;
    }
    setConfirming(null);
    onDirtyChange?.(false);
    toast.success("課程已刪除");
    router.push("/lessons");
  };

  // ── 顯示用 ────────────────────────────────────────────────
  const currentStyle = danceStyleId !== null ? (byId.get(danceStyleId) ?? lesson.danceStyle) : null;
  const currentLocation = allLocations.find((l) => l.id === locationId);
  // 封存的分部不給新選，但這門課已經掛著的照樣列出。
  const locationOptions = currentLocation?.archivedAt ? [...locations, currentLocation] : locations;
  const groupName = groupId !== null ? (groups?.find((g) => g.id === groupId)?.name ?? lesson.group?.name) : null;
  const termNumber =
    lesson.groupId !== null && siblings ? (termNumbers(siblings.lessons).get(lesson.id) ?? null) : null;
  const slot = slotOf(lesson.periods);

  const personName = (id: number) =>
    teachers.find((t) => t.id === id)?.name ??
    [...lesson.teachers, ...lesson.assistants].find((t) => t.id === id)?.name ??
    "";
  const teacherOptions = teachers.filter(
    (t) => (!t.archivedAt && canTeach(t.kind)) || selectedTeacherIds.includes(t.id)
  );
  const assistantOptions = assistantsFirst(teachers).filter(
    (t) => !selectedTeacherIds.includes(t.id) && (!t.archivedAt || selectedAssistantIds.includes(t.id))
  );
  const toggleId = (ids: number[], id: number) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);

  const split = parseRevenueSplit(lesson.revenueSplit);
  const splitSummary =
    split && split.steps.length > 0
      ? `${split.steps.map((s) => s.label).join("、")}，剩下歸${split.remainderLabel}`
      : null;

  const dropInPrices = dropInPlans.extras.length
    ? [{ name: dropInPlans.name, amount: dropInAmount }, ...dropInPlans.extras]
    : [{ name: dropInPlans.name || "每堂", amount: dropInAmount }];
  const dropInValid = parseDropInPrice(true, dropInAmount) !== undefined;
  const showDropInEditor = dropInEnabled && (dropInEditing || !dropInValid || Boolean(errors.dropInPrice));
  const canAddPrice = dropInPlans.extras.length + 1 < MAX_DROP_IN_OPTIONS;

  const footerMessage =
    errorCount > 0
      ? { text: `有 ${errorCount} 個地方要修正才能儲存`, className: "font-semibold text-danger-700" }
      : { text: "有還沒儲存的變更", className: "font-semibold text-warning-800" };

  // ── 名稱 ──────────────────────────────────────────────────
  const groupLine =
    groupId !== lesson.groupId
      ? groupId === null
        ? "儲存後不再跟其他期串在一起"
        : `儲存後串到「${groupName ?? ""}」`
      : groupId === null
        ? "沒有跟其他期串在一起"
        : termNumber !== null
          ? groupName && groupName !== lessonName
            ? `「${groupName}」的第 ${termNumber} 期`
            : `同一門課的第 ${termNumber} 期`
          : `屬於「${groupName ?? ""}」`;

  const nameGroup = (
    <SettingsGroup
      title="名稱"
      errors={[errors.lessonName, errors.danceStyle]}
      footer="在課程列表按「開新一期」，下一期會沿用這個課名，自動串成同一門課，看得到歷屆。"
      className="lg:col-start-1 lg:row-start-1"
    >
      <div className="flex flex-col gap-2.5 px-4 py-3.5">
        <label htmlFor={nameInputId} className="text-[13px] text-ink-2">
          課名
        </label>
        <input
          id={nameInputId}
          value={lessonName}
          placeholder="例：Bachata Lv1"
          onChange={(e) => {
            clearError("lessonName");
            setLessonName(e.target.value);
          }}
          className="h-11 rounded-[10px] border border-[#d6e2dc] bg-white px-3 text-[17px] font-semibold text-ink outline-none placeholder:font-normal placeholder:text-ink-3 focus:border-primary-600 focus:ring-2 focus:ring-primary-100"
        />
        <p className="rounded-[10px] bg-primary-50 px-3 py-2.5 text-[13px] leading-relaxed text-primary-800">
          學生在 LINE 課表看到：<b className="font-semibold">{lessonName.trim() || "（還沒取名）"}</b>
          {slot && ` · ${slot}`}
        </p>
        <button
          type="button"
          aria-expanded={picker === "group"}
          onClick={() => setPicker(picker === "group" ? null : "group")}
          className={cn(
            "-mx-1 flex min-h-9 cursor-pointer items-center gap-1 self-start rounded-lg px-1 text-left text-[13px] text-ink-3 hover:bg-primary-50",
            FOCUS_RING
          )}
        >
          <span>{groupLine}</span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center font-semibold text-primary-800">
            {picker === "group" ? "完成" : groupId === null ? "串起來" : "改"}
            {picker !== "group" && <ChevronRight aria-hidden="true" className="size-3.5" />}
          </span>
        </button>
        {picker === "group" && (
          <div className="flex flex-col gap-2 rounded-[10px] bg-[#fafcfb] p-3">
            <p className="text-[13px] leading-relaxed text-ink-2">
              「課種」把同一門課的各期串在一起看歷屆紀錄、沿用分潤。一般不用改；串錯了才換。
            </p>
            <LessonGroupSelect hideLabel groupId={groupId} onChange={setGroupId} />
          </div>
        )}
      </div>
      <PickRow
        label="舞種與階級"
        hint="決定誰能用複習卡"
        value={
          currentStyle ? (
            <>
              <DanceStyleDot style={currentStyle} />
              <span className="truncate">
                {currentStyle.name}
                {hasLevels && ` · ${danceLevelLabel(level)}`}
              </span>
            </>
          ) : (
            <span className="text-ink-3">還沒選</span>
          )
        }
        {...pickerProps("danceStyle")}
      >
        {styles.map((style) => (
          <CheckRow
            key={style.id}
            checked={style.id === danceStyleId}
            leading={<DanceStyleDot style={style} />}
            onToggle={() => {
              setDanceStyleId(style.id);
              clearError("danceStyle");
              if (!style.hasLevels) setPicker(null);
            }}
          >
            {style.name}
          </CheckRow>
        ))}
        {hasLevels && (
          <GroupedRow label="階級">
            <SegmentedControl
              ariaLabel="階級"
              className="w-56"
              value={level}
              onChange={setLevel}
              options={DANCE_LEVELS.map((l) => ({ value: l.value, label: l.label }))}
            />
          </GroupedRow>
        )}
      </PickRow>
    </SettingsGroup>
  );

  // ── 學生怎麼付錢 ─────────────────────────────────────────
  const payGroup = (
    <SettingsGroup
      title="學生怎麼付錢"
      errors={[errors.dropInPrice, errors.cards, errors.term]}
      className="lg:col-start-2 lg:row-span-2 lg:row-start-1"
    >
      <div className="flex items-start gap-3 px-4 py-3.5">
        <div className="min-w-0 flex-1">
          <div className="text-base font-semibold text-ink">單堂付費</div>
          <div className="mt-0.5 text-[13px] leading-relaxed text-ink-2">來一次付一次，現場收錢，不用先買卡</div>
          {dropInEnabled && !showDropInEditor && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {dropInPrices.map((price, index) => (
                <button
                  key={index}
                  type="button"
                  onClick={() => setDropInEditing(true)}
                  aria-label={`修改單堂價 ${price.name} $${price.amount}`}
                  className={cn(
                    "flex min-h-10 cursor-pointer items-center gap-1.5 rounded-[10px] border border-primary-300 bg-primary-50 px-3 text-sm text-ink hover:bg-primary-100",
                    FOCUS_RING
                  )}
                >
                  <b className="font-semibold tabular-nums">${formatMoney(Number(price.amount))}</b>
                  <span className="text-ink-2">{price.name}</span>
                </button>
              ))}
              {canAddPrice && (
                <button
                  type="button"
                  onClick={() => {
                    setDropInPlans({
                      ...dropInPlans,
                      extras: [...dropInPlans.extras, { name: "", amount: "", note: "" }],
                    });
                    setDropInEditing(true);
                  }}
                  className={cn(
                    "flex min-h-10 cursor-pointer items-center gap-1 rounded-[10px] border border-dashed border-[#c9d6d0] bg-white px-3 text-sm font-medium text-primary-800 hover:bg-primary-50",
                    FOCUS_RING
                  )}
                >
                  <Plus aria-hidden="true" className="size-4" />
                  價格
                </button>
              )}
            </div>
          )}
          {showDropInEditor && (
            <div className="mt-3 flex flex-col gap-1">
              <DropInPriceField
                hideToggle
                enabled
                amount={dropInAmount}
                onEnabledChange={() => {}}
                onAmountChange={(amount) => {
                  setDropInAmount(amount);
                  clearError("dropInPrice");
                }}
                plans={dropInPlans}
                onPlansChange={(plans) => {
                  setDropInPlans(plans);
                  clearError("dropInPrice");
                }}
              />
              {dropInValid && buildDropInOptions(true, dropInAmount, dropInPlans) !== undefined && (
                <LinkButton className="-ml-2 self-start" onClick={() => setDropInEditing(false)}>
                  完成
                </LinkButton>
              )}
            </div>
          )}
        </div>
        <ToggleSwitch
          checked={dropInEnabled}
          onChange={(enabled) => {
            setDropInEnabled(enabled);
            if (enabled && !dropInAmount.trim()) setDropInEditing(true);
            setErrors((prev) => ({ ...prev, dropInPrice: undefined, cards: undefined }));
          }}
          label="單堂付費"
        />
      </div>

      <CardsBlock
        selectedCardIds={selectedCardIds}
        onChange={(value) => {
          setSelectedCardIds(value);
          clearError("cards");
        }}
        danceStyleId={danceStyleId}
        dropInEnabled={dropInEnabled}
        {...pickerProps("cards")}
      />

      <div className="py-1.5">
        <TermPriceField
          draft={termDraft}
          kind={kind}
          periodCount={lesson.periods.length}
          lockedReason={enrolledCount > 0 ? `已有 ${enrolledCount} 人報名，整期價和堂數不能改。` : undefined}
          onChange={(draft) => {
            setTermDraft(draft);
            setErrors((prev) => ({ ...prev, term: undefined, cards: undefined }));
          }}
          toggle={(checked, onToggle, label) => <ToggleSwitch checked={checked} onChange={onToggle} label={label} />}
        />
      </div>
    </SettingsGroup>
  );

  // ── 上課方式 ──────────────────────────────────────────────
  const peopleNames = (ids: number[]) => ids.map(personName).filter(Boolean).join("、");
  const howGroup = (
    <SettingsGroup title="上課方式" errors={[errors.teachers]} className="lg:col-start-1 lg:row-start-2">
      <GroupedRow
        label={
          <span className="inline-flex items-center gap-0.5 text-ink">
            型態
            <InfoTip label="課程型態說明">
              固定堂數：先排好幾堂，上完自動結束。
              <br />
              持續開課：一堂一堂往下加，你按結束才結束。
            </InfoTip>
          </span>
        }
      >
        <SegmentedControl
          ariaLabel="課程型態"
          className="w-52"
          value={kind}
          onChange={setKind}
          options={[
            { value: "fixed", label: "固定堂數" },
            { value: "ongoing", label: "持續開課" },
          ]}
        />
      </GroupedRow>
      <GroupedRow label={<span className="text-ink">每次扣幾格課卡</span>}>
        <SegmentedControl
          ariaLabel="每次扣幾格課卡"
          className="w-36"
          value={sessionsPerAttendance}
          onChange={setSessionsPerAttendance}
          options={[1, 2, 3].map((n) => ({ value: n, label: String(n) }))}
        />
      </GroupedRow>
      {locationOptions.length > 0 && (
        <PickRow
          label="分部"
          value={currentLocation?.name ?? <span className="text-ink-3">不指定</span>}
          {...pickerProps("location")}
        >
          {locationOptions.map((location) => (
            <CheckRow
              key={location.id}
              checked={location.id === locationId}
              onToggle={() => {
                setLocationId(location.id);
                setPicker(null);
              }}
            >
              {location.name}
            </CheckRow>
          ))}
          <CheckRow
            checked={locationId === null}
            onToggle={() => {
              setLocationId(null);
              setPicker(null);
            }}
          >
            <span className="text-ink-3">不指定</span>
          </CheckRow>
        </PickRow>
      )}
      <PickRow
        label="老師"
        value={
          selectedTeacherIds.length > 0 ? (
            <span className="truncate">{peopleNames(selectedTeacherIds)}</span>
          ) : (
            <span className="text-ink-3">還沒選</span>
          )
        }
        {...pickerProps("teachers")}
      >
        {teacherOptions.map((teacher) => (
          <CheckRow
            key={teacher.id}
            checked={selectedTeacherIds.includes(teacher.id)}
            leading={<TeacherAvatar name={teacher.name} color={teacher.color} size="sm" />}
            onToggle={() => {
              const value = toggleId(selectedTeacherIds, teacher.id);
              setSelectedTeacherIds(value);
              // 同一個人不能又是老師又是小幫手——選成老師就從小幫手拿掉。
              setSelectedAssistantIds((prev) => prev.filter((id) => !value.includes(id)));
              clearError("teachers");
            }}
          >
            {teacher.name}
          </CheckRow>
        ))}
        <ActionRow onClick={() => setTeacherFormKey(Date.now())}>＋ 新增老師</ActionRow>
      </PickRow>
      {(assistantOptions.length > 0 || selectedAssistantIds.length > 0) && (
        <PickRow
          label="小幫手"
          value={
            selectedAssistantIds.length > 0 ? (
              <span className="truncate">{peopleNames(selectedAssistantIds)}</span>
            ) : (
              <span className="text-ink-3">沒有</span>
            )
          }
          {...pickerProps("assistants")}
        >
          {assistantOptions.map((teacher) => (
            <CheckRow
              key={teacher.id}
              checked={selectedAssistantIds.includes(teacher.id)}
              leading={<TeacherAvatar name={teacher.name} color={teacher.color} size="sm" />}
              onToggle={() => setSelectedAssistantIds(toggleId(selectedAssistantIds, teacher.id))}
            >
              {teacher.name}
            </CheckRow>
          ))}
        </PickRow>
      )}
      {revenueSplit && (
        <PickRow
          label="分潤"
          value={splitSummary ? <span className="truncate">{splitSummary}</span> : <span className="text-ink-3">沒設定</span>}
          {...pickerProps("split")}
        />
      )}
    </SettingsGroup>
  );

  return (
    <div
      ref={rootRef}
      className={cn("flex flex-col px-4 pt-5 pb-28 lg:rounded-2xl lg:px-6 lg:pt-6 lg:pb-6", GROUPED_PAGE_BG)}
    >
      <div className="flex flex-col gap-6 lg:grid lg:max-w-[1180px] lg:grid-cols-2 lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-8 lg:gap-y-6">
        {nameGroup}
        {payGroup}
        {howGroup}
      </div>

      {revenueSplit && picker === "split" && (
        <section
          ref={splitRef}
          aria-label="分潤"
          className="mt-6 flex flex-col gap-3 rounded-xl bg-white px-4 py-4 lg:max-w-[1180px] lg:px-6 lg:py-5"
        >
          <div className="-mb-1 flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-ink-2">分潤</h3>
            <LinkButton onClick={() => setPicker(null)}>收起</LinkButton>
          </div>
          {revenueSplit}
        </section>
      )}

      {/* 結束／刪除：放最後、跟設定分開，文字按鈕。 */}
      <section aria-label={isEndedByHand ? "重新開課" : "結束這門課"} className="mt-6 px-1">
        <div className="-ml-2 flex flex-wrap items-center gap-x-3">
          <button
            type="button"
            onClick={() => setConfirming("end")}
            className={`${DANGER_TEXT_BUTTON} text-warning-800 hover:bg-warning-100`}
          >
            {isEndedByHand ? "重新開課" : "結束這門課"}
          </button>
          <button
            type="button"
            onClick={handleDeleteClick}
            disabled={isCheckingDeletion || isDeleting}
            className={`${DANGER_TEXT_BUTTON} text-danger-700 hover:bg-danger-50 disabled:opacity-50`}
          >
            刪除
          </button>
        </div>
        <p className="text-xs leading-relaxed text-ink-3">
          {isEndedByHand
            ? "這門課已手動結束；重新開課或排新時段都會回到「進行中」。"
            : "結束後紀錄都會保留，之後可以重新開課。"}
          開錯了、還沒有人上過的課可以刪除。
        </p>
      </section>

      {(isDirty || errorCount > 0) && (
        <div
          data-in-app="flush-bottom"
          // Clears the floating BottomNav, like StudentDetail's action bar.
          className="sticky bottom-[calc(5rem+env(safe-area-inset-bottom))] z-10 -mx-1 mt-6 flex items-center gap-2.5 rounded-2xl border border-line bg-white px-4 py-3 shadow-[0_8px_24px_-12px_rgba(16,28,23,0.25)] lg:bottom-6 lg:mx-0 lg:max-w-[1180px]"
        >
          <span className={`min-w-0 flex-1 text-[13px] ${footerMessage.className}`}>{footerMessage.text}</span>
          <Button variant="text" onClick={handleCancel} disabled={!isDirty}>
            取消
          </Button>
          <Button onClick={handleSubmit} isLoading={isLoading} disabled={!isDirty}>
            儲存
          </Button>
        </div>
      )}

      {teacherFormKey !== null && (
        <TeacherForm
          key={teacherFormKey}
          open
          onClose={() => setTeacherFormKey(null)}
          onCreated={(teacher) => {
            setSelectedTeacherIds((prev) => [...prev, teacher.id]);
            clearError("teachers");
          }}
        />
      )}
      <ConfirmDialog
        open={confirming === "end"}
        title={isEndedByHand ? "重新開課？" : "結束這門課程？"}
        message={[
          isEndedByHand ? "課程會回到「進行中」。" : "課程會移到「已結束」，紀錄都會保留，之後可以重新開課。",
          isDirty ? "還沒儲存的變更會被捨棄。" : "",
        ].join("")}
        confirmLabel={isEndedByHand ? "重新開課" : "結束課程"}
        isLoading={isEnding || isReopening}
        onConfirm={handleEndToggle}
        onCancel={() => setConfirming(null)}
      />
      <DeleteLessonDialog
        open={confirming === "delete"}
        check={deletionCheck}
        isDeleting={isDeleting}
        onConfirm={handleDelete}
        onClose={() => setConfirming(null)}
      />
    </div>
  );
};

const DANGER_TEXT_BUTTON =
  "flex min-h-11 cursor-pointer items-center rounded-lg px-2 text-[15px] font-semibold focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary-300";

const validateForm = (data: {
  lessonName: string;
  teachers: number[];
  cards: number[];
  danceStyleId: number | null;
  dropInEnabled: boolean;
  dropInPrice: number | null | undefined;
  termEnabled: boolean;
}) => {
  const errors: FormErrors = {};
  if (!data.lessonName.trim()) {
    errors.lessonName = validationErrors.lessonName;
  }
  if (data.danceStyleId === null) {
    errors.danceStyle = validationErrors.danceStyle;
  }
  if (data.dropInPrice === undefined) {
    errors.dropInPrice = validationErrors.dropInPrice;
  }
  if (data.teachers.length === 0) {
    errors.teachers = validationErrors.teachers;
  }
  // 開了單堂付費或整期的課可以不收課卡。
  if (data.cards.length === 0 && !data.dropInEnabled && !data.termEnabled) {
    errors.cards = validationErrors.cards;
  }
  return errors;
};

export default SettingSection;
