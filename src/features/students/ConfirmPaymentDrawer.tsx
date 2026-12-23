"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import Drawer from "@/components/Drawer";
import Select from "@/components/Select";
import SegmentedTabs from "@/components/SegmentedTabs";
import Field, { FieldLabel } from "@/components/Field";
import { formatMoney } from "@/lib/money";
import { formatCardSerial } from "@/lib/cardSerial";
import {
  PaymentMethod,
  useConfirmStudentCardPaymentMutation,
} from "@/store/slices/students";
import { useGetMembershipsQuery } from "@/store/slices/memberships";
import { useGetMeQuery } from "@/store/slices/me";
import {
  useConfirmDropInPaymentMutation,
  useConfirmEnrollmentPaymentMutation,
  useUpdateEnrollmentMutation,
} from "@/store/slices/lessons";

export interface ConfirmPaymentTarget {
  studentId: number;
  /** 課卡；整期報名、單堂給 0，改給 enrollmentId／dropInChargeId。 */
  studentCardId: number;
  /** 整期報名（LessonEnrollment）的確認收款。 */
  enrollmentId?: number;
  /** 單堂費（DropInCharge）的確認收款。 */
  dropInChargeId?: number;
  studentName: string;
  /** 收的是什麼：「進階6堂」「單堂 · 學生價」「Salsa 初階 整期」 */
  cardName: string;
  serialNumber?: number;
  /** 補充一行：哪天哪堂課（「12/17 Bachata training」）。 */
  detail?: string;
  finalPrice: number;
}

const METHOD_OPTIONS = [
  { value: "CASH", label: "現金" },
  { value: "TRANSFER", label: "轉帳" },
] as const;

/** 成員不多就一排按鈕直接點；再多才收進下拉。 */
const RECEIVER_BUTTONS_MAX = 3;

/**
 * 確認收款（設計稿 Ops10）：大大的金額、怎麼付的（現金／轉帳＋末五碼）、錢現在在誰手上
 * （收款人，預設自己，學生轉到老師帳戶就改選老師）。課卡、單堂、整期共用這一張。
 * 金額只有單堂、整期能在這裡改（當場給特價）；課卡的價錢是買的時候定的。
 */
export default function ConfirmPaymentDrawer({
  target,
  onClose,
  onConfirmed,
}: {
  target: ConfirmPaymentTarget | null;
  onClose: () => void;
  onConfirmed?: () => void;
}) {
  const { data: me } = useGetMeQuery();
  const { data: memberships } = useGetMembershipsQuery(undefined, { skip: !target });
  const [confirmCardPayment, { isLoading: isConfirmingCard }] = useConfirmStudentCardPaymentMutation();
  const [confirmEnrollmentPayment, { isLoading: isConfirmingEnrollment }] = useConfirmEnrollmentPaymentMutation();
  const [confirmDropInPayment, { isLoading: isConfirmingDropIn }] = useConfirmDropInPaymentMutation();
  const [updateEnrollment, { isLoading: isUpdatingEnrollment }] = useUpdateEnrollmentMutation();
  const isLoading = isConfirmingCard || isConfirmingEnrollment || isConfirmingDropIn || isUpdatingEnrollment;
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [reference, setReference] = useState("");
  const [receiverUserId, setReceiverUserId] = useState<number | null>(null);
  /** null = 沒在改金額（照原價）。 */
  const [amountDraft, setAmountDraft] = useState<string | null>(null);

  // Reset per target; the receiver defaults to whoever is confirming.
  useEffect(() => {
    if (!target) return;
    setMethod("CASH");
    setReference("");
    setReceiverUserId(null);
    setAmountDraft(null);
  }, [target]);

  if (!target) return null;

  const receiver = receiverUserId ?? me?.id ?? null;
  const canEditAmount = target.dropInChargeId !== undefined || target.enrollmentId !== undefined;
  const amount = amountDraft === null ? target.finalPrice : Number(amountDraft);
  const amountValid = amountDraft === null || (/^\d+$/.test(amountDraft.trim()) && Number.isSafeInteger(amount));
  const members = memberships ?? [];
  const receiverLabel = (m: (typeof members)[number]) =>
    m.userId === me?.id ? `我（${m.user.name}）` : m.user.name;

  const handleSubmit = async () => {
    if (!amountValid) return;
    try {
      const payment = {
        paymentMethod: method,
        paymentReference: method === "TRANSFER" ? reference.trim() || null : null,
        receiverUserId: receiver ?? undefined,
      };
      const changed = amount !== target.finalPrice;
      if (target.dropInChargeId !== undefined) {
        await confirmDropInPayment({
          chargeId: target.dropInChargeId,
          ...(changed && { amount }),
          ...payment,
        }).unwrap();
      } else if (target.enrollmentId !== undefined) {
        // 整期的價錢記在報名上（會回頭改已點名那幾堂的收入），先改價再收款。
        if (changed) await updateEnrollment({ enrollmentId: target.enrollmentId, price: amount }).unwrap();
        await confirmEnrollmentPayment({ enrollmentId: target.enrollmentId, ...payment }).unwrap();
      } else {
        await confirmCardPayment({ id: target.studentId, studentCardId: target.studentCardId, ...payment }).unwrap();
      }
      toast.success(`收到 ${target.studentName} $${formatMoney(amount)}`);
      onConfirmed?.();
      onClose();
    } catch {
      toast.error("確認收款失敗");
    }
  };

  const what = [
    target.cardName,
    target.serialNumber !== undefined && formatCardSerial(target.serialNumber),
    target.detail,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Drawer
      open
      title={`確認收到 ${target.studentName} 的錢`}
      subtitle={what}
      onClose={onClose}
      onSubmit={handleSubmit}
      isLoading={isLoading}
      disabled={!amountValid}
      submitText={`確認收到 $${formatMoney(amountValid ? amount : target.finalPrice)}`}
    >
      <div className="flex flex-col gap-5 pb-4">
        {amountDraft === null ? (
          <div className="flex items-baseline justify-center gap-3">
            <p className="text-[44px] font-semibold leading-[52px] tabular-nums text-ink">
              ${formatMoney(target.finalPrice)}
            </p>
            {canEditAmount && (
              <button
                type="button"
                onClick={() => setAmountDraft(String(target.finalPrice))}
                className="-mx-2 min-h-11 cursor-pointer rounded-lg px-2 text-sm font-medium text-primary-800 outline-none hover:bg-primary-50 focus-visible:ring-[3px] focus-visible:ring-primary-300"
              >
                改金額
              </button>
            )}
          </div>
        ) : (
          <Field
            label="實收金額"
            hint={`（原本 $${formatMoney(target.finalPrice)}）`}
            inputMode="numeric"
            autoFocus
            value={amountDraft}
            onChange={(e) => setAmountDraft(e.target.value)}
            error={amountValid ? undefined : "請填整數金額"}
          />
        )}

        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-neutral-900">怎麼付的</p>
          <SegmentedTabs
            ariaLabel="付款方式"
            options={METHOD_OPTIONS}
            value={method}
            onChange={setMethod}
            fill
          />
        </div>

        {method === "TRANSFER" && (
          <Field
            label="轉帳末五碼"
            hint="（選填）"
            inputMode="numeric"
            maxLength={20}
            value={reference}
            onChange={(e) => setReference(e.target.value)}
          />
        )}

        {members.length > 1 && (
          <div className="flex flex-col gap-2">
            {members.length <= RECEIVER_BUTTONS_MAX ? (
              <>
                <p className="text-sm font-medium text-neutral-900">錢在誰手上</p>
                <SegmentedTabs
                  ariaLabel="錢在誰手上"
                  options={members.map((m) => ({ value: String(m.userId), label: receiverLabel(m) }))}
                  value={String(receiver ?? "")}
                  onChange={(value) => setReceiverUserId(Number(value))}
                  fill
                />
              </>
            ) : (
              <>
                <FieldLabel htmlFor="payment-receiver">錢在誰手上</FieldLabel>
                <Select
                  id="payment-receiver"
                  value={receiver ?? undefined}
                  onChange={setReceiverUserId}
                  options={members.map((m) => ({ value: m.userId, label: receiverLabel(m) }))}
                />
              </>
            )}
          </div>
        )}
      </div>
    </Drawer>
  );
}
