"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import Drawer from "@/components/Drawer";
import ConfirmDialog from "@/components/ConfirmDialog";
import SegmentedTabs from "@/components/SegmentedTabs";
import { useQuickOpenLessonMutation, type UsualLesson } from "@/store/slices/lessons";
import { useCreateScheduleEventMutation } from "@/store/slices/scheduleEvents";
import { usualCardTitle, usualCloseEvents, usualMeta, usualWeekday } from "./today";

const hhmm = (iso: string) => format(new Date(iso), "HH:mm");

type Weeks = "1" | "4";

/** 照上次開一堂（設計稿 Quick2）：跟上次一模一樣，只選開今天或之後每週都開。 */
const QuickOpenDrawer = ({ item, onClose }: { item: UsualLesson | null; onClose: () => void }) => {
  const router = useRouter();
  const [weeks, setWeeks] = useState<Weeks>("1");
  const [quickOpen, { isLoading }] = useQuickOpenLessonMutation();
  if (!item) return null;

  const people = [
    ...item.teachers.map((t) => t.name),
    ...item.assistants.map((t) => `${t.name}（小幫手）`),
  ].join("、");

  const handleSubmit = async () => {
    try {
      const { periodId } = await quickOpen({
        id: item.lessonId,
        fromPeriodId: item.lastPeriodId,
        weeks: weeks === "4" ? 4 : 1,
      }).unwrap();
      router.push(`/lessons/${item.lessonId}/periods/${periodId}/check`);
    } catch {
      toast.error("開課失敗，請再試一次");
    }
  };

  const rows: [string, string][] = [
    ["時間", `今天 ${hhmm(item.startTime)}–${hhmm(item.endTime)}`],
    ["地點", item.location?.name ?? "沒有設定"],
    ["老師、小幫手", people || "還沒排"],
    ["收的卡", item.cards.map((c) => c.name).join("、") || "沒有掛卡"],
  ];

  return (
    <Drawer
      open
      title={`開今天的 ${item.lessonName}`}
      subtitle={`跟上次 ${format(new Date(item.lastStartTime), "M/d")} 一模一樣，要改再點進去改。`}
      onClose={onClose}
      onSubmit={handleSubmit}
      isLoading={isLoading}
      submitText="開課，開始點名"
    >
      <dl className="overflow-hidden rounded-2xl bg-band">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-4 border-b border-white px-4 py-3.5 last:border-b-0">
            <dt className="shrink-0 text-[15px] text-ink-2">{label}</dt>
            <dd className="min-w-0 text-right text-[15px] font-semibold text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      <SegmentedTabs
        className="mt-4"
        fill
        ariaLabel="開幾週"
        value={weeks}
        onChange={setWeeks}
        options={[
          { value: "1", label: "只開今天這堂" },
          { value: "4", label: `之後每週${usualWeekday(item)}都開` },
        ]}
      />
      {/* 佔位：選「每週都開」才有字，沒字時也留同樣的高度，分段控制才不會貼著按鈕 */}
      <p className="mt-2 min-h-5 pb-3 text-[13px] text-ink-3">
        {weeks === "4" ? "先開 4 週（含今天），之後再從課程頁加。" : ""}
      </p>
    </Drawer>
  );
};

/**
 * 今天頁：平常有課、今天還沒開（設計稿 Quick1）。不開的話學生在 LINE 簽到看不到這堂。
 * 每堂「開這堂」開 Drawer；兩堂以上多一個「N 堂都開」（只開今天、不跳頁）；
 * 「今天不上課」建停課事件——學生在 LINE 課表會看到，所以先確認。
 */
const UsualLessonCard = ({ lessons }: { lessons: UsualLesson[] }) => {
  const [opening, setOpening] = useState<UsualLesson | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [openingAll, setOpeningAll] = useState(false);
  const [quickOpen] = useQuickOpenLessonMutation();
  const [createEvent, { isLoading: closing }] = useCreateScheduleEventMutation();
  if (lessons.length === 0) return null;

  const openAll = async () => {
    setOpeningAll(true);
    try {
      for (const item of lessons) {
        await quickOpen({ id: item.lessonId, fromPeriodId: item.lastPeriodId, weeks: 1 }).unwrap();
      }
      toast.success(`開好了，學生現在可以在 LINE 簽到`);
    } catch {
      toast.error("開課失敗，請再試一次");
    } finally {
      setOpeningAll(false);
    }
  };

  const closeToday = async () => {
    try {
      for (const draft of usualCloseEvents(lessons)) {
        await createEvent(draft).unwrap();
      }
      toast.success("已經標成今天停課");
      setConfirmClose(false);
    } catch {
      toast.error("沒有存成功，請再試一次");
    }
  };

  const names = lessons.map((l) => l.lessonName).join("、");

  return (
    <section aria-labelledby="usual-heading" className="mb-8 rounded-[20px] bg-warning-50 px-[18px] pb-2 pt-[18px]">
      <h2 id="usual-heading" className="text-[17px] font-semibold text-ink">
        {usualCardTitle(lessons)}
      </h2>
      <p className="mb-3 mt-1 text-sm text-ink-2">沒開課的話，學生在 LINE 簽到會看不到這堂。</p>
      <ul>
        {lessons.map((item) => (
          <li key={item.lastPeriodId} className="flex items-center gap-3 border-t border-warning-200 py-2.5">
            <span className="w-12 shrink-0 text-[15px] font-semibold tabular-nums text-ink">{hhmm(item.startTime)}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-semibold text-ink">{item.lessonName}</span>
              <span className="block truncate text-[13px] text-ink-2">{usualMeta(item)}</span>
            </span>
            <Button size="sm" className="h-11 shrink-0 rounded-xl" onClick={() => setOpening(item)}>
              開這堂
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex justify-between border-t border-warning-200">
        {lessons.length > 1 ? (
          <Button variant="text" className="h-11 px-0" onClick={openAll} isLoading={openingAll}>
            {lessons.length === 2 ? "兩堂都開" : `${lessons.length} 堂都開`}
          </Button>
        ) : (
          <span />
        )}
        <Button variant="text" className="h-11 px-0" onClick={() => setConfirmClose(true)}>
          今天不上課
        </Button>
      </div>

      <QuickOpenDrawer key={opening?.lastPeriodId} item={opening} onClose={() => setOpening(null)} />
      <ConfirmDialog
        open={confirmClose}
        title="今天不上課？"
        message={`會在課表加一筆今天「${names}」停課，學生在 LINE 課表會看到。`}
        confirmLabel="今天停課"
        onConfirm={closeToday}
        onCancel={() => setConfirmClose(false)}
        isLoading={closing}
      />
    </section>
  );
};

export default UsualLessonCard;
