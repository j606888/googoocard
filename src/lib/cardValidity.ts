import { addDaysToDateKey, toTaipeiDateKey } from "@/lib/taipei-date";

/**
 * 課卡使用期限。`Card.validDays` 是方案的規則（null = 不限期，預設），買的那天把最後能用的那天
 * 抄到 `StudentCard.validUntil`（台北日期，含當天）。之後改方案不影響已經賣出的卡。
 * 過了期限由每天的排程停用（src/service/cardExpiry.ts）——能不能用一律只看 `expiredAt`。
 */
export const MAX_VALID_DAYS = 1095;
/** 表單上直接點的選項。 */
export const VALID_DAYS_OPTIONS = [30, 60, 90, 180, 365] as const;

/** 「2027-03-15」↔ `@db.Date`（UTC 午夜）。 */
export const dateFromKey = (key: string) => new Date(`${key}T00:00:00Z`);
export const keyFromDate = (date: Date | string) => new Date(date).toISOString().slice(0, 10);

/** 買卡當天算第一天之後再加 `validDays` 天；不限期是 null。 */
export function validUntilFor(validDays: number | null | undefined, purchasedAt = new Date()): Date | null {
  return validDays ? dateFromKey(addDaysToDateKey(toTaipeiDateKey(purchasedAt), validDays)) : null;
}

/** 這張卡是因為過了期限才停用的（不是老師手動停用）。 */
export function lapsed(card: { expiredAt: Date | string | null; validUntil?: Date | string | null }): boolean {
  if (!card.expiredAt || !card.validUntil) return false;
  return toTaipeiDateKey(new Date(card.expiredAt)) > keyFromDate(card.validUntil);
}

/**
 * 這張卡能不能付 `dateKey`（台北日期）那堂課。隔天才補點名時，卡可能已經被每天的排程停用了，
 * 但上課那天還沒過期——照樣算得到。手動停用、轉走的不行。
 */
export function usableOn(
  card: { expiredAt: Date | null; validUntil: Date | null; convertedToId: number | null; transferredToId: number | null },
  dateKey: string
): boolean {
  if (!card.expiredAt) return true;
  return (
    lapsed(card) && card.convertedToId === null && card.transferredToId === null && keyFromDate(card.validUntil!) >= dateKey
  );
}

/** 好幾張卡併成一張：有一張不限期就不限期，否則留最晚的。 */
export function latestValidUntil(cards: { validUntil: Date | null }[]): Date | null {
  if (cards.some((c) => c.validUntil === null)) return null;
  return new Date(Math.max(...cards.map((c) => c.validUntil!.getTime())));
}
