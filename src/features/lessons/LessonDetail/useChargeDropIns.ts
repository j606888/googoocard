import { useState } from "react";
import { toast } from "sonner";
import { useChargeDropInMutation } from "@/store/slices/lessons";
import type { DropInToCharge } from "./PeriodAttendanceForm";

/**
 * 點名寫入之後，把老師在點名頁選「單堂」的人各記一筆未付單堂（下課結帳頁收）。
 * 點名本身已經成功了——這裡失敗不擋流程：那個人會留在結帳頁的「還沒決定怎麼付」，老師當場再選一次。
 */
export const useChargeDropIns = ({ id, periodId }: { id: number; periodId: number }) => {
  const [chargeDropIn] = useChargeDropInMutation();
  const [isCharging, setIsCharging] = useState(false);

  const chargeDropIns = async (dropIns: DropInToCharge[] | undefined) => {
    if (!dropIns || dropIns.length === 0) return;
    setIsCharging(true);
    try {
      const results = await Promise.allSettled(
        dropIns.map(({ studentId, amount, optionName }) =>
          chargeDropIn({
            id,
            periodId,
            studentId,
            amount,
            ...(optionName ? { optionName } : {}),
            isPaid: false,
          }).unwrap()
        )
      );
      const failed = results.filter((result) => result.status === "rejected").length;
      if (failed > 0) toast.error(`${failed} 個人的單堂沒記成功，請在結帳頁再選一次`);
    } finally {
      setIsCharging(false);
    }
  };

  return { chargeDropIns, isCharging };
};
