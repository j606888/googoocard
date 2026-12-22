/**
 * 補點名一堂接一堂：今天頁「開始補」把還沒點名的時段串成 `?queue=57:1203,59:1210`
 * （課程 id:時段 id），點名頁 → 下課結帳頁 → 下一堂的點名頁一路帶著走。
 * 網址就是狀態，重新整理、回上一頁都不會亂。
 */
export type QueueItem = { lessonId: number; periodId: number };

const MAX_QUEUE = 30;
const isId = (n: number) => Number.isInteger(n) && n > 0;

/** `?queue=` 的值 → 隊伍（去掉格式不對的、重複的時段）。 */
export const parseQueue = (raw: string | null | undefined): QueueItem[] => {
  if (!raw) return [];
  const seen = new Set<number>();
  const items: QueueItem[] = [];
  for (const part of raw.split(",")) {
    const [lessonId, periodId, ...rest] = part.split(":").map(Number);
    if (rest.length > 0 || !isId(lessonId) || !isId(periodId) || seen.has(periodId)) continue;
    seen.add(periodId);
    items.push({ lessonId, periodId });
  }
  return items.slice(0, MAX_QUEUE);
};

export const formatQueue = (queue: QueueItem[]): string =>
  queue.map(({ lessonId, periodId }) => `${lessonId}:${periodId}`).join(",");

/** 這一堂在隊伍裡第幾個（1 起算）、下一堂是誰；不在隊伍裡（或隊伍只有它自己）回 null。 */
export const queuePosition = (
  queue: QueueItem[],
  periodId: number
): { index: number; total: number; next: QueueItem | null } | null => {
  const at = queue.findIndex((item) => item.periodId === periodId);
  if (at < 0 || queue.length < 2) return null;
  return { index: at + 1, total: queue.length, next: queue[at + 1] ?? null };
};

/** 接在網址後面的那一段（含開頭的 `?` 或 `&`）；沒有隊伍是空字串。 */
export const queueParam = (queue: QueueItem[], lead: "?" | "&"): string =>
  queue.length > 1 ? `${lead}queue=${formatQueue(queue)}` : "";

/** 隊伍第一堂的點名頁網址（今天頁「開始補」）；只有一堂就不帶隊伍。 */
export const queueStartHref = (queue: QueueItem[]): string | null =>
  queue.length === 0
    ? null
    : `/lessons/${queue[0].lessonId}/periods/${queue[0].periodId}/check${queueParam(queue, "?")}`;
