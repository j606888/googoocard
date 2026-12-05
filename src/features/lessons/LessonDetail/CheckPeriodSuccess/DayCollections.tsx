"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { formatMoney } from "@/lib/money";
import { formatCardSerial } from "@/lib/cardSerial";
import { toTaipeiDateKey } from "@/lib/taipei-date";
import { useGetDayCollectionsQuery } from "@/store/slices/students";
import { useGetMeQuery } from "@/store/slices/me";
import ConfirmPaymentDrawer, {
  ConfirmPaymentTarget,
} from "@/features/students/ConfirmPaymentDrawer";
import { Button } from "@/components/ui/button";

const METHOD_LABEL = { CASH: "現金", TRANSFER: "轉帳" } as const;

/**
 * 下課對帳：這天整間教室現場收了多少（收款人跟手上的現金對一下），以及今天來上課、
 * 還欠款的學生——下課逐一收，收完就從清單消失。2026-12 起收成一列，點開才看明細：
 * 「這堂收入」才是單堂紀錄的主角，這裡是對帳用的另一種錢。今天還有人沒付款時預設展開。
 */
const DayCollections = ({ date }: { date: string }) => {
  const { data } = useGetDayCollectionsQuery({ date });
  const { data: me } = useGetMeQuery();
  const [paying, setPaying] = useState<ConfirmPaymentTarget | null>(null);
  const [expanded, setExpanded] = useState<boolean | null>(null);

  if (!data || (data.collected.length === 0 && data.unpaid.length === 0)) return null;

  const isToday = date === toTaipeiDateKey(new Date());
  const dayWord = isToday ? "今天" : "這天";
  const myCash = data.collected.find(
    (c) => c.receiverUserId === me?.id && c.paymentMethod === "CASH"
  );
  // 「暘收現金 2 筆、又嘉收轉帳 1 筆」——摘要只放前兩組，其他點開看。
  const who = data.collected
    .slice(0, 2)
    .map(
      (c) =>
        `${c.receiverName ?? "未記錄收款人"}收${c.paymentMethod ? METHOD_LABEL[c.paymentMethod] : ""} ${c.count} 筆`
    )
    .join("、");
  const open = expanded ?? (isToday && data.unpaid.length > 0);

  return (
    <details
      open={open}
      onToggle={(e) => setExpanded(e.currentTarget.open)}
      className="group w-full border-t border-line pt-3 text-sm text-ink-2"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          {data.collected.length > 0 ? (
            <>
              <span className="font-medium text-ink">
                {dayWord}現場收了 ${formatMoney(data.collectedTotal)}
              </span>
              {who && <span> · {who}</span>}
            </>
          ) : (
            <span className="font-medium text-ink">{dayWord}還沒收到錢</span>
          )}
          {data.unpaid.length > 0 && (
            <span className="font-medium text-warning-900"> · 還沒付款 {data.unpaid.length} 筆</span>
          )}
        </span>
        <ChevronDown
          aria-hidden="true"
          className="size-4 shrink-0 text-ink-3 transition-transform group-open:rotate-180"
        />
      </summary>

      <div className="flex flex-col gap-3 pt-1 pb-1">
        {/* 兩個數字不一樣，沒講清楚的話每次都會被問。 */}
        <p className="leading-relaxed">
          這是整間教室{dayWord}現場買卡、付單堂實際收到的錢，對帳用；跟上面的「這堂收入」（來上課的人各扣一堂的價值）算法不同。
        </p>

        {myCash && (
          <p className="text-ink">
            你{dayWord}收到現金 <b className="tabular-nums">${formatMoney(myCash.total)}</b>
            <span className="text-ink-3">（{myCash.count} 筆，跟手上的錢對一下）</span>
          </p>
        )}

        {data.collected.length > 0 && (
          <ul className="divide-y divide-line">
            {data.collected.map((c) => (
              <li key={`${c.receiverUserId}-${c.paymentMethod}`} className="flex justify-between py-2">
                <span>
                  {c.receiverName ?? "未記錄收款人"} ·{" "}
                  {c.paymentMethod ? METHOD_LABEL[c.paymentMethod] : "未記錄方式"}
                  <span className="text-ink-3">（{c.count} 筆）</span>
                </span>
                <span className="font-semibold tabular-nums text-ink">${formatMoney(c.total)}</span>
              </li>
            ))}
          </ul>
        )}

        {data.unpaid.length > 0 && (
          <div className="flex flex-col gap-1">
            <p className="font-semibold text-warning-900">還沒付款 · {data.unpaid.length} 筆</p>
            <ul className="divide-y divide-line">
              {data.unpaid.map((u) => (
                <li key={u.studentCardId} className="flex items-center gap-3 py-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={u.student.avatarUrl} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-ink">{u.student.name}</p>
                    <p className="truncate text-xs text-ink-3">
                      {u.cardName} {formatCardSerial(u.serialNumber)}
                      {u.usedSessions > 0 ? ` · 已用 ${u.usedSessions} 堂` : ""}
                    </p>
                  </div>
                  <span className="shrink-0 font-bold tabular-nums text-ink">${formatMoney(u.finalPrice)}</span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setPaying({
                        studentId: u.student.id,
                        studentCardId: u.studentCardId,
                        studentName: u.student.name,
                        cardName: u.cardName,
                        serialNumber: u.serialNumber,
                        finalPrice: u.finalPrice,
                      })
                    }
                  >
                    收款
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <ConfirmPaymentDrawer target={paying} onClose={() => setPaying(null)} />
    </details>
  );
};

export default DayCollections;
