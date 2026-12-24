"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import ResponsiveDialog, { ResponsiveDialogTitle } from "@/components/ResponsiveDialog";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/money";
import { useReceiveMoneyMutation, useUndoReceiveMoneyMutation } from "@/store/slices/income";
import CardRows from "./CardRows";
import { behalfByCollector, sumBy } from "./incomeInsights";
import type { IncomeCard, MoneyKeepers } from "./types";

const FAILED = "沒有記到，畫面更新後再試一次";

/**
 * 「收到了」：代收的錢已經交過來。只有一個人可以選就直接記；有好幾個先問交給誰，
 * 這些卡歸哪個分部，那個分部管錢的人就排第一個。
 */
export const ReceiveButton = ({
  cards,
  money,
  label = "確認收到",
}: {
  cards: IncomeCard[];
  money: MoneyKeepers;
  label?: string;
}) => {
  const [asking, setAsking] = useState(false);
  const [receive, { isLoading }] = useReceiveMoneyMutation();
  const allowed = money.keepers.filter((k) => money.canReceiveFor.includes(k.userId));
  const target = cards[0]?.location?.id;
  const options = [...allowed]
    .sort((a, b) => Number(b.locationId === target) - Number(a.locationId === target))
    .filter((k, i, list) => list.findIndex((other) => other.userId === k.userId) === i);
  if (options.length === 0) return null;

  const submit = async (toUserId: number, name: string) => {
    try {
      await receive({ studentCardIds: cards.map((c) => c.id), toUserId }).unwrap();
      toast.success(`${name} 收到 $${formatMoney(sumBy(cards, (c) => c.finalPrice))}`);
    } catch {
      toast.error(FAILED);
    }
  };

  if (!asking) {
    return (
      <Button
        variant="secondary"
        size="sm"
        className="h-11 lg:h-9"
        isLoading={isLoading}
        onClick={() => (options.length === 1 ? submit(options[0].userId, options[0].name) : setAsking(true))}
      >
        {label}
      </Button>
    );
  }
  return (
    <div role="group" aria-label="錢交給誰了" className="flex flex-wrap items-center justify-end gap-2">
      <span className="text-[13px] text-ink-2">交給誰了？</span>
      {options.map((k) => (
        <Button key={k.userId} size="sm" className="h-11 lg:h-9" disabled={isLoading} onClick={() => submit(k.userId, k.name)}>
          {k.name}
        </Button>
      ))}
      <Button variant="ghost" size="sm" className="h-11 px-2 lg:h-9" disabled={isLoading} onClick={() => setAsking(false)}>
        取消
      </Button>
    </div>
  );
};

export const UndoReceiveButton = ({ card }: { card: IncomeCard }) => {
  const [undo, { isLoading }] = useUndoReceiveMoneyMutation();
  return (
    <Button
      variant="ghost"
      size="sm"
      className="h-11 px-2 text-[13px] text-ink-3 lg:h-9"
      isLoading={isLoading}
      onClick={() =>
        undo({ studentCardIds: [card.id] })
          .unwrap()
          .catch(() => toast.error(FAILED))
      }
    >
      其實還沒收到
    </Button>
  );
};

/** 還沒交過來的代收，一個代收的人一組——對方一次交一疊現金，就一次按完。 */
export const HandoverSheet = ({
  cards,
  money,
  onClose,
}: {
  cards: IncomeCard[];
  money: MoneyKeepers;
  onClose: () => void;
}) => {
  const groups = behalfByCollector(cards);
  return (
    <ResponsiveDialog open onClose={onClose} desktop="side" initialFocus="container" className="max-h-[92dvh] p-0 lg:max-h-none lg:w-[480px]">
      <header className="flex items-center gap-1 px-5 pb-1 pt-4 lg:px-6">
        <ResponsiveDialogTitle className="min-w-0 flex-1 text-xl font-semibold text-ink">代收還沒轉交</ResponsiveDialogTitle>
        <Button variant="ghost" size="icon" className="-mr-3 text-ink-3" aria-label="關閉" onClick={onClose}>
          <X />
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-8 lg:px-6">
        {groups.length === 0 && <p className="py-4 text-[15px] text-ink-2">都交過來了。</p>}
        {groups.map((group) => (
          <section key={group.key} className="mt-4 rounded-2xl border border-line px-4 pb-2 pt-3">
            <h3 className="flex items-baseline justify-between gap-3 text-[17px] font-semibold text-ink">
              <span className="min-w-0 truncate">{group.name}</span>
              <span className="tabular-nums">${formatMoney(sumBy(group.cards, (c) => c.finalPrice))}</span>
            </h3>
            {group.cards.length > 1 && (
              <div className="flex justify-end py-2">
                <ReceiveButton cards={group.cards} money={money} label={`${group.cards.length} 張全部收到`} />
              </div>
            )}
            <CardRows cards={group.cards} money={money} showDate />
          </section>
        ))}
      </div>
    </ResponsiveDialog>
  );
};
