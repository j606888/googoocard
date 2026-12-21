interface HandedCard {
  paidAt: Date | null;
  paidByUserId: number | null;
  paidBy: { name: string } | null;
  handedToUserId: number | null;
  handedAt: Date | null;
  handedTo: { name: string } | null;
}

/** Prisma `select`：算「錢現在在誰手上」要的欄位。 */
export const cardHolderSelect = {
  isPaid: true,
  paidAt: true,
  paidByUserId: true,
  paidBy: { select: { name: true } },
  handedToUserId: true,
  handedAt: true,
  handedTo: { select: { name: true } },
} as const;

/**
 * 代收的錢交出去之後，現在拿著錢的人就是 `handedTo`。把付款欄位換成「現在的樣子」，
 * 後面判斷錢在誰手上（標黃、分部帳）就不用再管有沒有代收過。
 */
export const asHeldNow = <C extends HandedCard>(card: C): C =>
  card.handedToUserId === null
    ? card
    : { ...card, paidByUserId: card.handedToUserId, paidBy: card.handedTo, paidAt: card.handedAt };
