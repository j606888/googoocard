"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useReceivers } from "@/components/ReceiverField";
import Select from "@/components/Select";
import { AvatarImg } from "@/components/StudentAvatar";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useConfirmStudentCardPaymentMutation } from "@/store/slices/students";
import {
  useConfirmDropInPaymentMutation,
  useConfirmEnrollmentPaymentMutation,
} from "@/store/slices/lessons";
import type { Due } from "./periodSummary";

const chip = (primary: boolean) =>
  cn(
    "min-h-11 shrink-0 cursor-pointer rounded-xl px-3.5 text-sm font-semibold outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-primary-300 disabled:cursor-default disabled:opacity-50",
    primary ? "bg-primary-900 text-white hover:bg-primary-800" : "bg-primary-100 text-primary-900 hover:bg-primary-200"
  );

/**
 * 下課結帳的「要收的錢」：這堂來的人裡還沒付的（課卡、單堂、整期），一人一列，
 * 當場按「收現金／收轉帳」就記好，收完那列就消失。收款人預設是按的人；錢直接給了別人就在上面換。
 * 「下次再收」只是把這列收起來——錢還是未付，會留在收款清單裡。
 */
const CheckoutDues = ({ dues }: { dues: Due[] }) => {
  const { myId, options: receivers } = useReceivers();
  const [pickedReceiver, setPickedReceiver] = useState<number | null>(null);
  const [confirmCard] = useConfirmStudentCardPaymentMutation();
  const [confirmDropIn] = useConfirmDropInPaymentMutation();
  const [confirmEnrollment] = useConfirmEnrollmentPaymentMutation();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [later, setLater] = useState<Set<string>>(new Set());

  if (dues.length === 0) return null;
  const total = dues.reduce((sum, due) => sum + due.amount, 0);

  const collect = async (due: Due, paymentMethod: "CASH" | "TRANSFER") => {
    setBusyKey(due.key);
    try {
      const receiverUserId = pickedReceiver ?? undefined;
      if (due.target.kind === "card") {
        await confirmCard({
          id: due.studentId,
          studentCardId: due.target.studentCardId,
          paymentMethod,
          receiverUserId,
        }).unwrap();
      } else if (due.target.kind === "dropIn") {
        await confirmDropIn({ chargeId: due.target.chargeId, paymentMethod, receiverUserId }).unwrap();
      } else {
        await confirmEnrollment({
          enrollmentId: due.target.enrollmentId,
          paymentMethod,
          receiverUserId,
        }).unwrap();
      }
      toast.success(`收到 ${due.studentName} $${formatMoney(due.amount)}（${paymentMethod === "CASH" ? "現金" : "轉帳"}）`);
    } catch {
      toast.error("收款沒記成功，再按一次");
    } finally {
      setBusyKey(null);
    }
  };
  const setLaterFor = (key: string, on: boolean) =>
    setLater((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });

  return (
    <section aria-labelledby="checkout-dues-heading">
      <div className="flex items-baseline justify-between">
        <h2 id="checkout-dues-heading" className="text-[17px] font-semibold text-ink">
          要收的錢
        </h2>
        <span className="text-[13px] tabular-nums text-ink-2">共 ${formatMoney(total)}</span>
      </div>
      {receivers.length > 1 && (
        <div className="mt-1 flex items-center gap-1 text-[13px] text-ink-2">
          收的錢在
          <Select
            size="plain"
            aria-label="收的錢在誰手上"
            value={pickedReceiver ?? myId ?? undefined}
            onChange={setPickedReceiver}
            options={receivers}
          />
          手上
        </div>
      )}
      <ul className="mt-1 flex flex-col">
        {dues.map((due) => {
          const isLater = later.has(due.key);
          const busy = busyKey === due.key;
          return (
            <li key={due.key} className="border-b border-line py-2.5">
              <div className="flex min-h-11 items-center gap-3">
                <AvatarImg src={due.studentAvatarUrl} alt="" className="size-9 shrink-0 rounded-full object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold text-ink">{due.studentName}</p>
                  <p className="truncate text-[13px] text-ink-2">
                    {due.what}
                    {isLater && " · 下次再收"}
                  </p>
                </div>
                <span className="shrink-0 text-[15px] font-semibold tabular-nums text-ink">
                  ${formatMoney(due.amount)}
                </span>
                {isLater && (
                  <button
                    type="button"
                    onClick={() => setLaterFor(due.key, false)}
                    className="-mr-2 min-h-11 shrink-0 cursor-pointer rounded-lg px-2 text-sm font-semibold text-primary-900 hover:bg-primary-50"
                  >
                    現在收
                  </button>
                )}
              </div>
              {!isLater && (
                <div className="mt-1 flex flex-wrap gap-2 pl-12">
                  <button type="button" disabled={busy} className={chip(true)} onClick={() => collect(due, "CASH")}>
                    收現金
                  </button>
                  <button type="button" disabled={busy} className={chip(false)} onClick={() => collect(due, "TRANSFER")}>
                    收轉帳
                  </button>
                  <button type="button" disabled={busy} className={chip(false)} onClick={() => setLaterFor(due.key, true)}>
                    下次再收
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
};

export default CheckoutDues;
