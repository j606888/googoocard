"use client";

import Link from "next/link";
import { formatMoney } from "@/lib/money";
import { ReceiveButton, UndoReceiveButton } from "./Handover";
import type { IncomeCard, MoneyKeepers } from "./types";
import { useLocationTones } from "./useLocationTones";

const shortDate = (date: string) => date.slice(5).split("-").map(Number).join("/");

const receiverText = (card: IncomeCard) => {
  if (!card.isPaid) return "";
  if (!card.receiver) return " · 沒記收款人";
  if (card.handedTo) return ` · ${card.receiver} 代收，${shortDate(card.handedTo.date)} 交給 ${card.handedTo.name}`;
  return ` · ${card.receiver} ${card.onBehalf ? "代收" : "收"}`;
};

/** 賣出的課卡：誰買的、誰收的、歸哪個分部；代收的可以按「確認收到」。 */
const CardRows = ({ cards, money, showDate = false }: { cards: IncomeCard[]; money: MoneyKeepers; showDate?: boolean }) => {
  const tones = useLocationTones();
  return (
    <ul className="divide-y divide-line">
      {cards.map((card) => {
        const pending = card.onBehalf || !card.location;
        const canUndo = card.handedTo && money.canReceiveFor.includes(card.handedTo.userId);
        return (
          <li key={card.id} className="py-1">
            <Link
              href={`/students/${card.studentId}`}
              className="-mx-2 flex min-h-13 items-center gap-2.5 rounded-lg px-2 py-1.5 outline-none hover:bg-neutral-100 focus-visible:ring-[3px] focus-visible:ring-primary-300"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-medium text-ink">{card.studentName}</span>
                <span className="block text-[13px] text-ink-3">
                  {showDate && `${shortDate(card.date)} · `}
                  {card.cardName}
                  {receiverText(card)}
                </span>
              </span>
              {card.isPaid ? (
                money.keepers.length > 0 && (
                  <span
                    className="shrink-0 rounded-md border border-transparent px-1.5 py-0.5 text-[13px] font-medium"
                    style={pending ? tones.hollow(card.location?.id) : tones.solid(card.location?.id)}
                  >
                    {!card.location ? "分部待確認" : `${card.onBehalf ? "要給" : "歸"}${card.location.name}`}
                  </span>
                )
              ) : (
                <span className="shrink-0 text-[13px] font-semibold text-warning-800">未付款</span>
              )}
              <span className="shrink-0 text-[15px] font-semibold tabular-nums text-ink">${formatMoney(card.finalPrice)}</span>
            </Link>
            {(card.onBehalf || canUndo) && money.canReceiveFor.length > 0 && (
              <div className="flex justify-end pb-1.5">
                {canUndo ? <UndoReceiveButton card={card} /> : <ReceiveButton cards={[card]} money={money} />}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
};

export default CardRows;
