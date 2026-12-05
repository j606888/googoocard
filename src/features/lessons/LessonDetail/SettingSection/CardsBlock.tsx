"use client";

import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { toast } from "sonner";
import CardFormDrawer from "@/features/cards/CardForm/CardFormDrawer";
import { ActionRow, CheckRow } from "@/features/lessons/newLesson/grouped";
import { cardMatchesLesson } from "@/domains/qualification";
import { formatMoney } from "@/lib/money";
import {
  type Card,
  useEnableCardMutation,
  useExpireCardMutation,
  useGetCardsQuery,
} from "@/store/slices/cards";
import { LinkButton } from "./parts";

/** 收的卡裡「單堂卡」：不是體驗卡、一張只有 1 堂、還在賣。 */
export const singleSessionCards = <T extends Pick<Card, "isTrial" | "sessions" | "expiredAt">>(cards: T[]) =>
  cards.filter((card) => !card.isTrial && card.sessions === 1 && !card.expiredAt);

const quoted = (cards: { name: string }[]) => cards.map((card) => `「${card.name}」`).join("");

/**
 * 「學生怎麼付錢」裡的課卡：平常列出收的卡（在賣的）；下架的卡收成一行灰字。
 * 「選卡 ›」在原地攤開所有能選的卡。
 *
 * 開了單堂付費、又還收「單堂卡」時，琥珀色提示可以把那幾張卡下架——下架＝`Card.expiredAt`
 * （課卡頁的「下架」）：之後整個教室都買不到，但學生手上的照樣能在這門課用完
 * （扣卡看的是 StudentCard，不看 Card.expiredAt）。卡不從這門課拿掉，免得手上還有的人用不了。
 */
const CardsBlock = ({
  selectedCardIds,
  onChange,
  danceStyleId,
  dropInEnabled,
  open,
  onOpenChange,
}: {
  selectedCardIds: number[];
  onChange: (ids: number[]) => void;
  danceStyleId: number | null;
  dropInEnabled: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const { data: cards, isLoading } = useGetCardsQuery();
  const [creating, setCreating] = useState(false);
  const [expireCard] = useExpireCardMutation();
  const [enableCard] = useEnableCardMutation();
  const [retiring, setRetiring] = useState(false);

  const all = [...(cards?.activeCards ?? []), ...(cards?.expiredCards ?? [])];
  const byId = new Map(all.map((card) => [card.id, card]));
  // 跟新增課程一樣：在賣的卡＋學生手上還有的下架卡＋已選的；別的舞種的複習卡不列。
  const candidates = [
    ...(cards?.activeCards ?? []),
    ...(cards?.expiredCards ?? []).filter(
      (card) => card.activeHolders > 0 || selectedCardIds.includes(card.id)
    ),
  ].filter((card) => cardMatchesLesson(card, danceStyleId));
  const accepted = selectedCardIds.flatMap((id) => {
    const card = byId.get(id);
    return card ? [card] : [];
  });
  const onSale = accepted.filter((card) => !card.expiredAt);
  const offSale = accepted.filter((card) => card.expiredAt);
  const singles = dropInEnabled ? singleSessionCards(accepted) : [];

  // 換舞種時拿掉不符的複習卡（跟新增課程的 CardGroup 同一條規則）。
  useEffect(() => {
    if (!cards || danceStyleId === null) return;
    const valid = selectedCardIds.filter((id) => {
      const card = byId.get(id);
      return !card || cardMatchesLesson(card, danceStyleId);
    });
    if (valid.length !== selectedCardIds.length) {
      toast.info("已移除與舞種不符的複習卡");
      onChange(valid);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [danceStyleId, cards, selectedCardIds]);

  const toggle = (id: number) =>
    onChange(selectedCardIds.includes(id) ? selectedCardIds.filter((x) => x !== id) : [...selectedCardIds, id]);

  const retire = async () => {
    const ids = singles.map((card) => card.id);
    setRetiring(true);
    try {
      await Promise.all(ids.map((id) => expireCard(id).unwrap()));
      toast.success(`已下架 ${ids.length} 張`, {
        description: "手上還有的學生照樣能用完",
        action: {
          label: "復原",
          onClick: () => {
            Promise.all(ids.map((id) => enableCard(id).unwrap())).catch(() =>
              toast.error("復原失敗，請到課卡頁重新開放購買")
            );
          },
        },
      });
    } catch {
      toast.error("下架失敗，請再試一次");
    } finally {
      setRetiring(false);
    }
  };

  return (
    <div className="px-4 py-3.5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-base font-semibold text-ink">課卡</span>
        <LinkButton expanded={open} onClick={() => onOpenChange(!open)}>
          {open ? (
            "完成"
          ) : (
            <>
              {selectedCardIds.length > 0 ? "選卡" : "＋ 收課卡"}
              <ChevronRight aria-hidden="true" className="size-4" />
            </>
          )}
        </LinkButton>
      </div>

      {open ? (
        <div className="-mx-4 mt-1 divide-y divide-[#eef2f0] border-y border-[#eef2f0]">
          {candidates.map((card) => (
            <CheckRow
              key={card.id}
              checked={selectedCardIds.includes(card.id)}
              onToggle={() => toggle(card.id)}
              hint={card.expiredAt ? "已下架" : `${card.sessions} 堂 · $${formatMoney(card.price)}`}
            >
              {card.name}
            </CheckRow>
          ))}
          <ActionRow onClick={() => setCreating(true)}>＋ 新增課卡</ActionRow>
        </div>
      ) : (
        <ul className="mt-1 flex flex-col text-sm leading-7">
          {onSale.map((card) => (
            <li key={card.id} className="flex items-baseline gap-2">
              <span className="min-w-0 truncate text-ink">{card.name}</span>
              <span className="shrink-0 tabular-nums text-ink-3">${formatMoney(card.price)}</span>
            </li>
          ))}
          {!isLoading && onSale.length === 0 && (
            <li className="text-ink-3">{offSale.length > 0 ? "沒有在賣的課卡" : "不收課卡"}</li>
          )}
        </ul>
      )}

      {singles.length > 0 && (
        <div className="mt-2.5 rounded-[10px] bg-warning-50 px-3 py-2.5 text-[13px] leading-relaxed text-warning-900">
          開了單堂付費，{quoted(singles)}
          {singles.length > 1 ? `這 ${singles.length} 張卡` : "這張卡"}
          可以下架了。下架後整個教室都買不到，手上還有的人照樣能用完。
          <div className="mt-2">
            <button
              type="button"
              onClick={retire}
              disabled={retiring}
              className="min-h-9 cursor-pointer rounded-lg bg-warning-800 px-3 text-[13px] font-semibold text-white hover:bg-warning-900 disabled:opacity-60"
            >
              {singles.length > 1 ? `下架這 ${singles.length} 張` : "下架這張"}
            </button>
          </div>
        </div>
      )}

      {!open && offSale.length > 0 && (
        <p className="mt-2 text-xs text-ink-3">
          已下架 {offSale.length} 張（{offSale.map((card) => card.name).join("、")}）——手上還有的照樣能用
        </p>
      )}

      {creating && (
        <CardFormDrawer
          target={{ mode: "new", danceStyleId }}
          onClose={() => setCreating(false)}
          onSaved={(cardId) => onChange([...selectedCardIds, cardId])}
        />
      )}
    </div>
  );
};

export default CardsBlock;
