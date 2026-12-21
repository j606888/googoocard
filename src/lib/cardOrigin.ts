interface OriginCard {
  id: number;
  origin: string;
  convertedFrom: { id: number }[];
  transferredFrom: { id: number } | null;
}

/**
 * 轉換／轉讓來的卡沒有金流，要知道「錢是誰收的」得一路往回找原本買的那張（可能合併自好幾張）。
 * 回傳一個查詢函式；找不到來源就當它自己是原卡。轉換鏈不會成環，但壞資料也不要卡死。
 */
export function cardRootsOf<C extends OriginCard>(cards: C[]) {
  const byId = new Map(cards.map((card) => [card.id, card]));
  const roots = (id: number, seen = new Set<number>()): C[] => {
    const card = byId.get(id);
    if (!card || seen.has(id)) return [];
    seen.add(id);
    if (card.origin === "PURCHASE") return [card];
    const from = [...card.convertedFrom, ...(card.transferredFrom ? [card.transferredFrom] : [])];
    const found = from.flatMap((f) => roots(f.id, seen));
    return found.length > 0 ? found : [card];
  };
  return (id: number) => roots(id);
}
