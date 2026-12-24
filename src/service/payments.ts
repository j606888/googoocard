import prisma from "@/lib/prisma";
import { formatCardSerial } from "@/lib/cardSerial";
import { dropInLabel } from "@/lib/dropInOptions";
import { parseTaipeiMonthRange } from "@/lib/taipei-date";

const student = { select: { id: true, name: true, avatarUrl: true } } as const;
const person = { select: { id: true, name: true } } as const;
/** 跟學生收錢的人；代收的後來交給了誰。 */
const holders = { paidBy: person, handedTo: person } as const;

/**
 * 收款頁「已確認」：這個月（台北時間，依確認收款的時間）收到的每一筆錢——
 * 課卡、單堂、整期排在一起，新的在上。每筆帶怎麼付的、誰收的、代收的交給了誰。
 * $0 的不列（體驗卡、這堂不收）；轉換／轉讓產生的卡沒有人真的收到錢，也不列
 * （同 src/app/api/student-cards/collections/route.ts）。
 */
export async function getConfirmedPayments(classroomId: number, monthKey: string) {
  const { start, end } = parseTaipeiMonthRange(monthKey);
  const paidAt = { gte: start, lt: end };
  const [cards, dropIns, enrollments] = await Promise.all([
    prisma.studentCard.findMany({
      where: { student: { classroomId }, isPaid: true, origin: "PURCHASE", paidAt, finalPrice: { gt: 0 } },
      select: {
        id: true,
        serialNumber: true,
        finalPrice: true,
        paidAt: true,
        paymentMethod: true,
        card: { select: { name: true } },
        student,
        ...holders,
      },
    }),
    prisma.dropInCharge.findMany({
      where: { attendanceRecord: { student: { classroomId } }, isPaid: true, paidAt, amount: { gt: 0 } },
      select: {
        id: true,
        amount: true,
        optionName: true,
        paidAt: true,
        paymentMethod: true,
        ...holders,
        attendanceRecord: {
          select: { student, lessonPeriod: { select: { lesson: { select: { name: true } } } } },
        },
      },
    }),
    prisma.lessonEnrollment.findMany({
      where: { lesson: { classroomId }, isPaid: true, paidAt, price: { gt: 0 } },
      select: {
        id: true,
        price: true,
        paidAt: true,
        paymentMethod: true,
        student,
        ...holders,
        lesson: { select: { name: true } },
      },
    }),
  ]);

  const items = [
    ...cards.map((c) => ({
      key: `card-${c.id}`,
      kind: "card" as const,
      student: c.student,
      what: `${c.card.name} ${formatCardSerial(c.serialNumber)}`,
      amount: c.finalPrice,
      paidAt: c.paidAt!,
      paymentMethod: c.paymentMethod,
      receiver: c.paidBy,
      handedTo: c.handedTo,
    })),
    ...dropIns.map((d) => ({
      key: `dropin-${d.id}`,
      kind: "dropIn" as const,
      student: d.attendanceRecord.student,
      what: `${d.attendanceRecord.lessonPeriod.lesson.name} ${dropInLabel(d.optionName)}`,
      amount: d.amount,
      paidAt: d.paidAt!,
      paymentMethod: d.paymentMethod,
      receiver: d.paidBy,
      handedTo: d.handedTo,
    })),
    ...enrollments.map((e) => ({
      key: `enrollment-${e.id}`,
      kind: "enrollment" as const,
      student: e.student,
      what: `${e.lesson.name} 整期`,
      amount: e.price,
      paidAt: e.paidAt!,
      paymentMethod: e.paymentMethod,
      receiver: e.paidBy,
      handedTo: e.handedTo,
    })),
  ].sort((a, b) => b.paidAt.getTime() - a.paidAt.getTime());

  // 錢現在在誰手上（代收已經交出去的算收下的人）：一人一列，現金／轉帳各幾筆。
  const byHolder = new Map<string, { userId: number | null; name: string | null; total: number; cash: number; transfer: number; count: number }>();
  for (const item of items) {
    const person = item.handedTo ?? item.receiver;
    const key = String(person?.id ?? "none");
    const holder = byHolder.get(key) ?? {
      userId: person?.id ?? null,
      name: person?.name ?? null,
      total: 0,
      cash: 0,
      transfer: 0,
      count: 0,
    };
    holder.total += item.amount;
    holder.count += 1;
    if (item.paymentMethod === "CASH") holder.cash += 1;
    if (item.paymentMethod === "TRANSFER") holder.transfer += 1;
    byHolder.set(key, holder);
  }

  return {
    month: monthKey,
    total: items.reduce((sum, item) => sum + item.amount, 0),
    items,
    holders: [...byHolder.values()].sort((a, b) => b.total - a.total),
  };
}

export type ConfirmedPayments = Awaited<ReturnType<typeof getConfirmedPayments>>;
