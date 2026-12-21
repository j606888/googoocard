"use client";

import Link from "next/link";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { IncomeCard } from "./types";

/** 賣出的課卡：誰買的、誰收的、歸哪個分部。`keeperIds` 是帳有開的分部，第一個用綠色。 */
const CardRows = ({ cards, keeperIds }: { cards: IncomeCard[]; keeperIds: number[] }) => (
  <ul className="divide-y divide-line">
    {cards.map((card) => (
      <li key={card.id}>
        <Link
          href={`/students/${card.studentId}`}
          className="-mx-2 flex min-h-14 items-center gap-2.5 rounded-xl px-2 py-2 outline-none hover:bg-primary-50 focus-visible:ring-[3px] focus-visible:ring-primary-300"
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-medium text-ink">{card.studentName}</span>
            <span className="block text-[13px] text-ink-3">
              {card.cardName}
              {card.isPaid && ` · ${card.receiver ? `${card.receiver} ${card.onBehalf ? "代收" : "收"}` : "沒記收款人"}`}
            </span>
          </span>
          {card.isPaid ? (
            keeperIds.length > 0 && (
              <span
                className={cn(
                  "shrink-0 rounded-md px-1.5 py-0.5 text-[13px] font-medium",
                  card.onBehalf || !card.location
                    ? "bg-warning-100 text-warning-950"
                    : card.location.id === keeperIds[0]
                      ? "bg-primary-100 text-primary-900"
                      : "bg-slate-100 text-slate-700"
                )}
              >
                {!card.location ? "分部待確認" : `${card.onBehalf ? "要給" : "歸"}${card.location.name}`}
              </span>
            )
          ) : (
            <span className="shrink-0 text-[13px] font-semibold text-warning-800">未付款</span>
          )}
          <span className="shrink-0 text-[15px] font-semibold tabular-nums text-ink">${formatMoney(card.finalPrice)}</span>
        </Link>
      </li>
    ))}
  </ul>
);

export default CardRows;
