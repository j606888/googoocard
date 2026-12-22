/** "2000" → "2,000". Every displayed amount goes through this. */
export function formatMoney(amount: number): string {
  return Math.round(amount).toLocaleString();
}

/**
 * 一個人在某堂分到的錢。除不盡的（$2000 ÷ 6）四捨五入到整數——全站金額都是整數，
 * 只有這裡冒出 $333.3 反而像算錯；加總的那個數字另外算，不是把這些整數加起來。
 */
export function formatShare(amount: number): string {
  return `$${formatMoney(amount)}`;
}
