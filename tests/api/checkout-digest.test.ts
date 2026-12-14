import { describe, it, expect, beforeEach, vi } from "vitest";
import prisma from "@/lib/prisma";
import { resetDb, createClassroom, createCard, createLesson, createMember, createStudent, createStudentCard } from "../factories";

// 攔下對 Expo 的外呼：測試絕不可真的發推播。
const expo = vi.hoisted(() => ({
  sent: [] as { to: string; title: string; body: string; data?: Record<string, unknown> }[],
}));
vi.mock("@/lib/expoPush", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/expoPush")>();
  return {
    ...actual,
    sendExpoPush: async (messages: typeof expo.sent) => {
      expo.sent.push(...messages);
      return messages.map(() => ({ status: "ok", id: "ticket" }));
    },
  };
});

import { checkoutAlreadySent, checkoutBody, sendCheckoutDigests } from "@/service/checkout";

const MIN = 60 * 1000;
const NOW = new Date("2026-12-10T13:00:00Z"); // 台北 21:00

async function setup() {
  const classroom = await createClassroom();
  const { lesson } = await createLesson(classroom.id, { name: "Bachata 初階" });
  const user = await createMember(classroom.id, { email: "t@test.local", role: "teacher" });
  await prisma.pushToken.create({ data: { userId: user.id, token: "ExponentPushToken[teacher]", platform: "ios" } });
  const teacher = await prisma.teacher.create({ data: { name: "老師", classroomId: classroom.id, userId: user.id } });
  await prisma.lessonTeacher.create({ data: { lessonId: lesson.id, teacherId: teacher.id } });
  return { classroom, lesson };
}

/** `endedMinAgo` 分鐘前下課的時段（負的 = 還沒下課）。 */
const period = (lessonId: number, endedMinAgo: number) =>
  prisma.lessonPeriod.create({
    data: {
      lessonId,
      startTime: new Date(NOW.getTime() - (endedMinAgo + 90) * MIN),
      endTime: new Date(NOW.getTime() - endedMinAgo * MIN),
    },
  });

describe("下課結帳", () => {
  beforeEach(async () => {
    await resetDb();
    expo.sent = [];
  });

  it("單堂、課卡、整期、沒有課卡合併成一則，付過的不算，只推一次", async () => {
    const { classroom, lesson } = await setup();
    const p = await period(lesson.id, 2);
    const card = await createCard(classroom.id, { name: "8 堂卡" });
    const attend = async (name: string, data: object = {}) => {
      const student = await createStudent(classroom.id, { name });
      return { student, attend: (extra: object = {}) =>
        prisma.attendanceRecord.create({ data: { studentId: student.id, lessonPeriodId: p.id, ...data, ...extra } }) };
    };
    await (await attend("小安", { dropInCharge: { create: { amount: 400 } } })).attend();
    await (await attend("小宇", { dropInCharge: { create: { amount: 400 } } })).attend();
    await (await attend("付過", { dropInCharge: { create: { amount: 400, isPaid: true } } })).attend();
    const buyer = await attend("小美");
    const unpaid = await createStudentCard(buyer.student.id, card.id, { isPaid: false });
    await prisma.studentCard.update({ where: { id: unpaid.id }, data: { finalPrice: 2400 } });
    await buyer.attend({ studentCardId: unpaid.id });
    const term = await attend("阿明");
    const enrollment = await prisma.lessonEnrollment.create({
      data: { lessonId: lesson.id, studentId: term.student.id, price: 3000, sessions: 8 },
    });
    await term.attend({ enrollmentId: enrollment.id });
    await (await attend("阿哲")).attend();

    expect(await sendCheckoutDigests(NOW)).toBe(1);
    expect(expo.sent).toHaveLength(1);
    expect(expo.sent[0]).toMatchObject({
      to: "ExponentPushToken[teacher]",
      title: "Bachata 初階 下課了，5 人要結帳",
      body: "小安、小宇 單堂 NT$800，小美「8 堂卡」NT$2,400，阿明 整期 NT$3,000，阿哲 沒有課卡",
      data: { type: "CHECKOUT", path: `/lessons/${lesson.id}/periods/${p.id}/check-success` },
    });

    expect(await sendCheckoutDigests(new Date(NOW.getTime() + 5 * MIN))).toBe(0);
    expect(expo.sent).toHaveLength(1);
  });

  it("沒人要結帳不推，但標成檢查過；還沒下課、下課太久的不動", async () => {
    const { classroom, lesson } = await setup();
    const clean = await period(lesson.id, 1);
    const ongoing = await period(lesson.id, -10);
    const old = await period(lesson.id, 60 * 4);
    for (const p of [ongoing, old]) {
      const student = await createStudent(classroom.id);
      await prisma.attendanceRecord.create({ data: { studentId: student.id, lessonPeriodId: p.id } });
    }

    expect(await sendCheckoutDigests(NOW)).toBe(0);
    expect(expo.sent).toHaveLength(0);
    // 檢查過的、太久的：之後才簽到的要當下推；還沒下課的等合併
    expect(await checkoutAlreadySent([clean.id], NOW)).toBe(true);
    expect(await checkoutAlreadySent([old.id], NOW)).toBe(true);
    expect(await checkoutAlreadySent([ongoing.id], NOW)).toBe(false);
  });

  it("名字最多列三個，兩張以上的課卡只寫總額", () => {
    expect(
      checkoutBody({
        dropIns: [],
        cards: [
          { name: "A", cardName: "8 堂卡", amount: 2400 },
          { name: "B", cardName: "4 堂卡", amount: 1400 },
        ],
        enrollments: [],
        noCard: ["C", "D", "E", "F"],
      })
    ).toBe("A、B 課卡 NT$3,800，C、D、E 等 4 人 沒有課卡");
  });
});
