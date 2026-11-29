import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AttendanceRecord, Lesson, useConsumeStudentCardMutation } from "@/store/slices/lessons";
import { useGetStudentCardsByLessonQuery, useMergeStudentCardsMutation } from "@/store/slices/students";
import { canMergeCard, mergeResultOf } from "@/domains/cardConversion";
import { formatCardSerial } from "@/lib/cardSerial";
import { Button } from "@/components/ui/button";
import ConfirmDialog from "@/components/ConfirmDialog";

/**
 * 一次扣好幾格（外師課）、沒有一張卡夠扣，但這堂課能用的卡加起來夠：
 * 先把它們合併成一張新卡（POST .../student-cards/merge），再拿新卡扣這筆出席。
 * 不拆扣到兩張卡上（2026-10-29 定案）。條件不成立時什麼都不畫。
 */
const MergeAndUseButton = ({
  record,
  lesson,
  studentId,
  periodId,
  onDone,
}: {
  record: AttendanceRecord;
  lesson: Lesson;
  studentId: number;
  periodId: number;
  onDone?: () => void;
}) => {
  const sessionsNeeded = record.sessionsUsed ?? 1;
  const { data: lessonCards } = useGetStudentCardsByLessonQuery(
    { studentId, lessonId: lesson.id },
    { skip: sessionsNeeded <= 1 }
  );
  const [mergeStudentCards, { isLoading: isMerging }] = useMergeStudentCardsMutation();
  const [consumeStudentCard, { isLoading: isConsuming }] = useConsumeStudentCardMutation();
  const [confirmOpen, setConfirmOpen] = useState(false);

  // 複習卡另有資格規則，而且目前不會遇到一次扣多格，不拿來湊。
  const sources = useMemo(
    () =>
      (lessonCards ?? [])
        .filter((card) => canMergeCard(card) && !card.card.isPracticeCard)
        .sort((a, b) => a.serialNumber - b.serialNumber),
    [lessonCards]
  );
  const result = mergeResultOf(sources);
  if (sessionsNeeded <= 1 || sources.length < 2 || result.sessions < sessionsNeeded) return null;

  // 新卡的卡種：堂數最多的那種方案（Zouk 8堂 ＋ Zouk單堂 → Zouk 8堂）。
  const target = sources.reduce((best, card) => (card.card.sessions > best.card.sessions ? card : best)).card;
  const serials = sources.map((card) => `${formatCardSerial(card.serialNumber)} 剩 ${card.remainingSessions}`).join("、");

  const handleConfirm = async () => {
    try {
      const merged = await mergeStudentCards({
        id: studentId,
        studentCardIds: sources.map((card) => card.id),
        targetCardId: target.id,
      }).unwrap();
      await consumeStudentCard({ id: lesson.id, periodId, studentId, studentCardId: merged.id }).unwrap();
      toast.success(`已合併成「${target.name}」${result.sessions} 堂並扣卡`);
      setConfirmOpen(false);
      onDone?.();
    } catch {
      toast.error("合併或扣卡失敗，請到學生頁確認卡況");
      setConfirmOpen(false);
    }
  };

  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setConfirmOpen(true)}>
        合併 {sources.length} 張卡後使用
      </Button>
      <ConfirmDialog
        open={confirmOpen}
        title="合併課卡並扣這堂？"
        message={`這堂一次扣 ${sessionsNeeded} 格，沒有一張卡夠扣。${serials} 會合併成「${target.name}」${result.sessions} 堂（價值照舊卡剩下的算），再扣這堂 ${sessionsNeeded} 格。舊卡會停用，合併後無法復原。`}
        confirmLabel="合併並使用"
        onConfirm={handleConfirm}
        onCancel={() => setConfirmOpen(false)}
        isLoading={isMerging || isConsuming}
      />
    </>
  );
};

export default MergeAndUseButton;
