import { computeSplit, type RevenueSplit } from "@/lib/revenueSplit";

/** 「1/3（33%）」「25%」：比例給人看，分數後面補一個約略的百分比。 */
export const ratioLabel = (num: number, den: number) =>
  den === 100 ? `${num}%` : `${num}/${den}（${Math.round((num / den) * 100)}%）`;

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

export interface TeacherShare {
  amount: number;
  /** 每一步一行：「總收入 × 1/3（33%）」「剩下的 $1,200 × 1/2（50%）」「固定 $500」。 */
  formulas: string[];
}

/**
 * 這位老師在這堂分到多少：照課程的分潤規則（`computeSplit`）分一次，
 * 把寫著他 `teacherId` 的每一步加起來。規則裡沒有他 → null（這堂不算他的）。
 */
export function teacherShare(income: number, split: RevenueSplit, teacherId: number): TeacherShare | null {
  const { lines } = computeSplit(income, split);
  let amount = 0;
  const formulas: string[] = [];
  let remaining = Math.round(income);
  split.steps.forEach((step, i) => {
    const line = lines[i];
    if (step.teacherId === teacherId) {
      amount += line.amount;
      if (step.basis === "fixed") formulas.push(`固定 ${money(line.amount)}`);
      else if (step.basis === "total") formulas.push(`總收入 × ${ratioLabel(step.num ?? 0, step.den ?? 1)}`);
      else formulas.push(`剩下的 ${money(Math.max(remaining, 0))} × ${ratioLabel(step.num ?? 0, step.den ?? 1)}`);
    }
    remaining -= line.amount;
  });
  return formulas.length > 0 ? { amount, formulas } : null;
}

/** 規則裡有沒有這個人。 */
export const splitIncludes = (split: RevenueSplit | null, teacherId: number) =>
  Boolean(split?.steps.some((step) => step.teacherId === teacherId));
