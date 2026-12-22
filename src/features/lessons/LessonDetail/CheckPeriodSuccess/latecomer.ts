import type { DropInOption } from "@/lib/dropInOptions";
import { formatMoney } from "@/lib/money";
import type { CardOption, CardPreview } from "@/service/attendancePreview";

/** 補簽時「這堂怎麼付」的一個選項。 */
export type LatecomerPay = { key: string; note: string } & (
  | { kind: "card"; studentCardId: number; card: CardOption }
  | { kind: "dropIn"; amount: number; optionName: string | null }
  | { kind: "later" }
);

const sessionsNote = (card: Pick<CardOption, "remaining" | "remainingAfter" | "totalSessions" | "unpaidAmount">) =>
  [
    card.totalSessions === 1 && card.remainingAfter <= 0
      ? "這堂用完"
      : `剩 ${card.remaining} → ${Math.max(card.remainingAfter, 0)}`,
    card.unpaidAmount > 0 && `未付 $${formatMoney(card.unpaidAmount)}`,
  ]
    .filter(Boolean)
    .join(" · ");

/**
 * 補簽的付法，第一個就是預設：他這堂能用的卡（照引擎推薦的順序）→ 單堂方案 → 沒卡才有「先記著」。
 * 整期的人不扣卡，只有一個選項。
 *
 * 引擎會自己扣卡的人（恰好一張能用，`auto`）**不給單堂**：補進去那一刻卡就扣了，
 * 單堂 API 不收已經扣卡的出席（`ALREADY_RESOLVED`）。這種人要付單堂，補簽後到「修改這堂點名」處理。
 */
export const latecomerPayOptions = (
  preview: CardPreview | undefined,
  dropInOptions: DropInOption[]
): LatecomerPay[] => {
  const cards: CardOption[] =
    preview?.kind === "auto"
      ? preview.options.length > 0
        ? // 引擎挑的那張排第一。
          [...preview.options].sort(
            (a, b) =>
              Number(b.studentCardId === preview.studentCardId) - Number(a.studentCardId === preview.studentCardId)
          )
        : [
            {
              studentCardId: preview.studentCardId,
              cardName: preview.cardName,
              remaining: preview.remaining,
              remainingAfter: preview.remainingAfter,
              totalSessions: preview.totalSessions,
              expiredAt: null,
              serialNumber: preview.serialNumber,
              purchasedAt: "",
              unpaidAmount: preview.unpaidAmount,
            },
          ]
      : preview?.kind === "choose"
        ? preview.options
        : [];
  const cardPays: LatecomerPay[] = cards.map((card) => ({
    key: `c${card.studentCardId}`,
    kind: "card",
    studentCardId: card.studentCardId,
    card,
    note: sessionsNote(card),
  }));
  if (preview?.kind === "enrolled") {
    return [{ key: "later", kind: "later", note: `整期 · 第 ${preview.index} / ${preview.sessions} 堂，不扣卡` }];
  }
  const dropInPays: LatecomerPay[] = (preview?.kind === "auto" ? [] : dropInOptions).map((option) => ({
    key: `d${option.name}`,
    kind: "dropIn",
    amount: option.price,
    optionName: option.name || null,
    note: "下課收，會進「還沒付」",
  }));
  const later: LatecomerPay[] =
    cardPays.length === 0 ? [{ key: "later", kind: "later", note: "沒卡，補進去之後再決定怎麼付" }] : [];
  return [...cardPays, ...dropInPays, ...later];
};
