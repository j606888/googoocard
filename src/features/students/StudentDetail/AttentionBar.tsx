"use client";

import { useState } from "react";
import { AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { StudentWithDetail } from "@/store/slices/students";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import ConfirmPaymentDrawer from "../ConfirmPaymentDrawer";
import { BuyCardDialog } from "./CardsSection/BuyCard";
import { attentionFor, renewalReminderText } from "./attention";

/**
 * 學生詳情頁首下方的一條提醒（右側抽屜與手機詳情頁共用）。
 * 未付款、已經沒卡要處理，用琥珀色條，動作就放在條上（確認收款／賣卡、複製提醒）——
 * 只告知不給動作的話，老師還要自己去找右上角的買卡、另外開 LINE 打字。
 * 有卡沒來只是提醒，一行淡字。
 */
const AttentionBar = ({
  student,
  className,
}: {
  student: StudentWithDetail;
  className?: string;
}) => {
  const [paying, setPaying] = useState(false);
  const [selling, setSelling] = useState(false);
  const attention = student.archivedAt ? null : attentionFor(student);
  if (!attention) return null;

  const needsAction = attention.kind !== "idle";
  const payCard = attention.kind === "unpaid" ? attention.card : null;
  const isRenewal = attention.kind === "renewal";
  const actionClass = "text-warning-950 hover:bg-warning-200/60 hover:text-warning-950";

  // 沒有老師手動發 LINE 的功能（自動的續卡提醒另外排程）：先複製一段話，老師貼到自己的 LINE。
  const copyReminder = async () => {
    try {
      await navigator.clipboard.writeText(renewalReminderText(student.name));
      toast.success("提醒文字已複製，貼到 LINE 傳給學生");
    } catch {
      toast.error("複製失敗，請再試一次");
    }
  };

  return (
    <div className={className}>
      <div
        role="status"
        className={cn(
          "flex min-h-11 items-center gap-3 text-sm",
          needsAction ? "rounded-xl bg-warning-100 px-4 py-2 text-warning-950" : "text-ink-2"
        )}
      >
        <AlertCircle aria-hidden="true" className="size-4 shrink-0" />
        <span className={cn("flex-1", needsAction && "font-semibold")}>{attention.message}</span>
        {payCard && (
          <Button
            type="button"
            variant="text"
            size="sm"
            className={cn("-mr-2", actionClass)}
            onClick={() => setPaying(true)}
          >
            確認收款
          </Button>
        )}
        {isRenewal && (
          <span className="-mr-2 flex shrink-0 items-center">
            <Button type="button" variant="text" size="sm" className={actionClass} onClick={copyReminder}>
              複製提醒
            </Button>
            <Button type="button" variant="text" size="sm" className={actionClass} onClick={() => setSelling(true)}>
              賣卡
            </Button>
          </span>
        )}
      </div>
      {isRenewal && <BuyCardDialog student={student} open={selling} onClose={() => setSelling(false)} />}
      {payCard && (
        <ConfirmPaymentDrawer
          target={
            paying
              ? {
                  studentId: student.id,
                  studentCardId: payCard.id,
                  studentName: student.name,
                  cardName: payCard.card.name,
                  serialNumber: payCard.serialNumber,
                  finalPrice: payCard.finalPrice,
                }
              : null
          }
          onClose={() => setPaying(false)}
        />
      )}
    </div>
  );
};

export default AttentionBar;
