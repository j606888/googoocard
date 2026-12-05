import type { CardStatus } from "@/domains/attendance/rosterInsights";
import StatusTag, { type StatusTone } from "@/components/StatusTag";
import { cn } from "@/lib/utils";
import { cardChip, type CardChip } from "./studentsTab";

// Lesson-scoped: "can tonight's session be charged to a card?". Deliberately
// never worded 需續約 — that is the classroom-wide tag from studentTag.ts and
// two different rules wearing one word on the same screen is how they get
// conflated.
//
// 2026-12：剩幾堂是中性的綠，只有剩 1 堂才琥珀；沒卡是灰的——沒卡不是警報，要處理的
// 已經列在「要處理」。
const TONE: Record<CardChip["tone"], StatusTone> = {
  ok: "positive",
  low: "warning",
  none: "neutral",
  term: "outline",
};

const CardStatusPill = ({ status, className }: { status: CardStatus; className?: string }) => {
  const chip = cardChip(status);
  return (
    <StatusTag
      tone={TONE[chip.tone]}
      className={cn("min-w-[52px] justify-center px-2", className)}
    >
      <span
        title={
          status.level === "none" && status.blockedCardCount > 0
            ? "有這堂課的複習卡，但學生還沒有該舞種的資格"
            : undefined
        }
      >
        {chip.label}
      </span>
    </StatusTag>
  );
};

export default CardStatusPill;
