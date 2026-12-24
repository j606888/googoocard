import { differenceInCalendarDays, format } from "date-fns";
import { dropInLabel } from "@/lib/dropInOptions";
import type { Todos } from "@/store/slices/todos";
import type { ConfirmPaymentTarget } from "@/features/students/ConfirmPaymentDrawer";

/** 收款頁「還沒付」的一筆：課卡、單堂、整期攤平成同一種列。 */
export interface UnpaidItem {
  key: string;
  student: Todos["unpaidCards"][number]["student"];
  /** 「進階6堂 · 12/8 買」「單堂・學生價 · 12/17 Bachata training」 */
  what: string;
  amount: number;
  /** 欠了幾天（從買卡／上課那天算，今天 = 0）。 */
  days: number;
  /** 交給確認收款抽屜的內容。 */
  target: ConfirmPaymentTarget;
}

const md = (iso: string) => format(new Date(iso), "M/d");
const daysAgo = (iso: string, now: Date) => Math.max(0, differenceInCalendarDays(now, new Date(iso)));

/**
 * 待處理裡三種沒收的錢 → 「今天下課要收」和「之前欠的」兩組（設計稿 Ops9）。
 *  - 今天：今天買的卡／今天被扣過的未付卡、今天那堂的單堂、今天報的整期
 *  - 還沒開課：先報了下一期的整期，第一堂那天才算欠（可以先收）
 *  - 之前欠的：其餘，欠最久的在最下面（先收今天的，再往回追）
 */
export function unpaidGroups(
  todos: Pick<Todos, "unpaidCards" | "unpaidDropIns" | "unpaidEnrollments"> & Partial<Pick<Todos, "upcomingEnrollments">>,
  now: Date
): { today: UnpaidItem[]; earlier: UnpaidItem[]; upcoming: UnpaidItem[] } {
  const enrollmentItem = (enrollment: Todos["unpaidEnrollments"][number]) => {
    // 提早報的從第一堂那天開始算欠幾天。
    const since =
      enrollment.firstPeriodAt && enrollment.firstPeriodAt > enrollment.createdAt
        ? enrollment.firstPeriodAt
        : enrollment.createdAt;
    return {
      key: `enrollment-${enrollment.id}`,
      student: enrollment.student,
      what: `${enrollment.lessonName} 整期 ${enrollment.sessions} 堂`,
      amount: enrollment.price,
      days: daysAgo(since, now),
      target: {
        studentId: enrollment.student.id,
        studentCardId: 0,
        enrollmentId: enrollment.id,
        studentName: enrollment.student.name,
        cardName: `${enrollment.lessonName} 整期`,
        finalPrice: enrollment.price,
      },
    };
  };
  const all: (UnpaidItem & { isToday: boolean })[] = [
    ...todos.unpaidCards.map((card) => {
      const days = daysAgo(card.createdAt, now);
      return {
        key: `card-${card.id}`,
        student: card.student,
        what: `${card.cardName} · ${md(card.createdAt)} ${card.purchaseSource === "STUDENT" ? "在 LINE 買" : "買"}`,
        amount: card.finalPrice,
        days,
        isToday: days === 0 || (card.usedIn ?? []).some((use) => daysAgo(use.startTime, now) === 0),
        target: {
          studentId: card.student.id,
          studentCardId: card.id,
          studentName: card.student.name,
          cardName: card.cardName,
          serialNumber: card.serialNumber,
          finalPrice: card.finalPrice,
        },
      };
    }),
    ...(todos.unpaidDropIns ?? []).map((charge) => {
      const days = daysAgo(charge.lessonPeriodStartTime, now);
      const detail = `${md(charge.lessonPeriodStartTime)} ${charge.lessonName}`;
      return {
        key: `dropin-${charge.id}`,
        student: charge.student,
        what: `${dropInLabel(charge.optionName)} · ${detail}`,
        amount: charge.amount,
        days,
        isToday: days === 0,
        target: {
          studentId: charge.student.id,
          studentCardId: 0,
          dropInChargeId: charge.id,
          studentName: charge.student.name,
          cardName: dropInLabel(charge.optionName),
          detail,
          finalPrice: charge.amount,
        },
      };
    }),
    ...(todos.unpaidEnrollments ?? []).map((enrollment) => {
      const item = enrollmentItem(enrollment);
      return { ...item, isToday: item.days === 0 };
    }),
  ];
  const pick = (isToday: boolean): UnpaidItem[] =>
    all.filter((item) => item.isToday === isToday).map((item) => ({
      key: item.key,
      student: item.student,
      what: item.what,
      amount: item.amount,
      days: item.days,
      target: item.target,
    }));
  return {
    today: pick(true),
    earlier: pick(false).sort((a, b) => a.days - b.days),
    upcoming: (todos.upcomingEnrollments ?? []).map(enrollmentItem),
  };
}

export const sumAmount = (items: { amount: number }[]) => items.reduce((sum, item) => sum + item.amount, 0);

/** 「現金 3 筆」「現金 2 筆 · 轉帳 1 筆」 */
export const holderNote = (holder: { cash: number; transfer: number; count: number }) => {
  const parts = [holder.cash > 0 && `現金 ${holder.cash} 筆`, holder.transfer > 0 && `轉帳 ${holder.transfer} 筆`].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : `${holder.count} 筆`;
};
