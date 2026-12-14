import prisma from "@/lib/prisma";
import { formatMoney } from "@/lib/money";
import { UNRESOLVED_ATTENDANCE } from "@/service/dropIn";
import { notifyClassroom } from "@/service/push";

/**
 * 「下課結帳」（CHECKOUT）：時段一結束，把這堂來的人裡還沒付錢的、沒有課卡的合併成一則。
 * 每 5 分鐘由 /api/cron/lesson-reminders 叫一次（sendLessonReminders）。
 *
 * - 沒人要結帳就不推，但一樣把 `checkoutReminderSentAt` 標起來：之後才補簽到、又要收錢的，
 *   由 selfCheckIn 當下推一則（`checkoutAlreadySent`）。
 * - 跟「今天」頁的「下課要收的錢」一樣不分是誰登記的：老師自己建的未付款也算。
 * - 下課超過 CHECKOUT_GIVE_UP_HOURS 小時就不補發（上線當下、排程停過一陣子時）。
 */
export const CHECKOUT_GIVE_UP_HOURS = 3;
/** 一組最多列幾個名字，其他寫「等 N 人」。 */
const MAX_NAMES = 3;

const giveUpBefore = (now: Date) =>
  new Date(now.getTime() - CHECKOUT_GIVE_UP_HOURS * 60 * 60 * 1000);

/**
 * 這些時段裡有沒有「下課結帳」已經不會再發的——有的話，新的欠款要當下推。
 * **不 throw**：呼叫時簽到已經寫入了，查不到就當作還沒發，不能讓學生看到簽到失敗。
 */
export async function checkoutAlreadySent(periodIds: number[], now = new Date()): Promise<boolean> {
  try {
    const gone = await prisma.lessonPeriod.count({
      where: {
        id: { in: periodIds },
        OR: [{ checkoutReminderSentAt: { not: null } }, { endTime: { lte: giveUpBefore(now) } }],
      },
    });
    return gone > 0;
  } catch (error) {
    console.error("[push] checkoutAlreadySent failed", error);
    return false;
  }
}

type Owing = {
  dropIns: { name: string; amount: number }[];
  cards: { name: string; cardName: string; amount: number }[];
  enrollments: { name: string; amount: number }[];
  noCard: string[];
};

const nameList = (all: string[]) => {
  const names = [...new Set(all)];
  return names.length > MAX_NAMES
    ? `${names.slice(0, MAX_NAMES).join("、")} 等 ${names.length} 人`
    : names.join("、");
};
const sum = (rows: { amount: number }[]) =>
  `NT$${formatMoney(rows.reduce((total, r) => total + r.amount, 0))}`;

/** 「小安、小宇 單堂 NT$800，小美「8 堂卡」NT$2,400，阿哲 沒有課卡」 */
export function checkoutBody({ dropIns, cards, enrollments, noCard }: Owing): string {
  const parts: string[] = [];
  if (dropIns.length > 0) parts.push(`${nameList(dropIns.map((r) => r.name))} 單堂 ${sum(dropIns)}`);
  if (cards.length === 1) parts.push(`${cards[0].name}「${cards[0].cardName}」${sum(cards)}`);
  if (cards.length > 1) parts.push(`${nameList(cards.map((r) => r.name))} 課卡 ${sum(cards)}`);
  if (enrollments.length > 0) {
    parts.push(`${nameList(enrollments.map((r) => r.name))} 整期 ${sum(enrollments)}`);
  }
  if (noCard.length > 0) parts.push(`${nameList(noCard)} 沒有課卡`);
  return parts.join("，");
}

/** 這個時段來的人裡，誰還沒付、誰沒有課卡；沒有人要結帳是 null。 */
async function owingIn(periodId: number): Promise<{ people: number; owing: Owing } | null> {
  const records = await prisma.attendanceRecord.findMany({
    where: {
      lessonPeriodId: periodId,
      OR: [
        { dropInCharge: { isPaid: false } },
        { studentCard: { isPaid: false } },
        { enrollment: { isPaid: false } },
        UNRESOLVED_ATTENDANCE,
      ],
    },
    orderBy: { createdAt: "asc" },
    select: {
      student: { select: { name: true } },
      dropInCharge: { select: { amount: true } },
      studentCard: { select: { finalPrice: true, card: { select: { name: true } } } },
      enrollment: { select: { price: true } },
    },
  });
  if (records.length === 0) return null;

  const owing: Owing = { dropIns: [], cards: [], enrollments: [], noCard: [] };
  for (const { student: { name }, dropInCharge, studentCard, enrollment } of records) {
    if (dropInCharge) owing.dropIns.push({ name, amount: dropInCharge.amount });
    else if (studentCard) {
      owing.cards.push({ name, cardName: studentCard.card.name, amount: studentCard.finalPrice });
    } else if (enrollment) owing.enrollments.push({ name, amount: enrollment.price });
    else owing.noCard.push(name);
  }
  // 一個時段一位學生只會有一筆出席。
  return { people: records.length, owing };
}

export async function sendCheckoutDigests(now: Date): Promise<number> {
  const periods = await prisma.lessonPeriod.findMany({
    where: {
      checkoutReminderSentAt: null,
      endTime: { lte: now, gt: giveUpBefore(now) },
      // 手動結束的課照發：最後一堂上完就按結束，錢還是要收。
      lesson: { classroom: { deletedAt: null } },
    },
    select: { id: true, lesson: { select: { id: true, name: true, classroomId: true } } },
  });

  let sent = 0;
  for (const { id, lesson } of periods) {
    // 先搶再發：排程重送或兩輪重疊時不會重複推。
    const { count } = await prisma.lessonPeriod.updateMany({
      where: { id, checkoutReminderSentAt: null },
      data: { checkoutReminderSentAt: now },
    });
    if (count !== 1) continue;
    const found = await owingIn(id);
    if (!found) continue;
    await notifyClassroom(
      lesson.classroomId,
      {
        type: "CHECKOUT",
        title: `${lesson.name} 下課了，${found.people} 人要結帳`,
        body: checkoutBody(found.owing),
        path: `/lessons/${lesson.id}/periods/${id}/check-success`,
      },
      { lessonId: lesson.id }
    );
    sent++;
  }
  return sent;
}
