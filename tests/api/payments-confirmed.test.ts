import { describe, it, expect, beforeEach, vi } from "vitest";
import prisma from "@/lib/prisma";
import {
  resetDb,
  createClassroom,
  createMember,
  createStudent,
  createCard,
  createStudentCard,
  createLesson,
  createPendingAttendance,
} from "../factories";

const auth = vi.hoisted(() => ({ userId: 1, classroomId: 0 }));
vi.mock("@/lib/auth", () => ({ decodeAuthToken: async () => auth }));

import { GET } from "@/app/api/payments/confirmed/route";
import { toTaipeiMonthKey } from "@/lib/taipei-date";

const get = (query = "") =>
  GET(new Request(`http://test.local/api/payments/confirmed${query}`), { params: Promise.resolve({}) });

describe("GET /api/payments/confirmed（收款頁「已確認」）", () => {
  let classroomId: number;
  const now = new Date();
  const month = toTaipeiMonthKey(now);

  beforeEach(async () => {
    await resetDb();
    classroomId = (await createClassroom()).id;
    auth.classroomId = classroomId;
  });

  it("課卡、單堂、整期排在一起（新的在上），並依收款人加總", async () => {
    const teacher = await createMember(classroomId, { email: "t@test.local", name: "林老師" });
    const card = await createCard(classroomId, { name: "進階6堂" });
    const { lesson, period } = await createLesson(classroomId, { withPeriod: true, name: "Bachata" });
    const minutesAgo = (n: number) => new Date(now.getTime() - n); // 毫秒就夠分先後，不會跨月

    const a = await createStudent(classroomId, { name: "A" });
    const sc = await createStudentCard(a.id, card.id, { finalPrice: 2000, isPaid: false });
    await prisma.studentCard.update({
      where: { id: sc.id },
      data: { isPaid: true, paidAt: minutesAgo(3), paidByUserId: 1, paymentMethod: "CASH" },
    });

    const b = await createStudent(classroomId, { name: "B" });
    const record = await createPendingAttendance(period!.id, b.id);
    await prisma.dropInCharge.create({
      data: {
        attendanceRecordId: record.id,
        amount: 350,
        optionName: "學生價",
        isPaid: true,
        paidAt: minutesAgo(2),
        paidByUserId: teacher.id,
        paymentMethod: "TRANSFER",
      },
    });

    const c = await createStudent(classroomId, { name: "C" });
    await prisma.lessonEnrollment.create({
      data: {
        lessonId: lesson.id,
        studentId: c.id,
        price: 3200,
        sessions: 8,
        isPaid: true,
        paidAt: minutesAgo(1),
        paidByUserId: teacher.id,
        paymentMethod: "CASH",
      },
    });

    // 不該出現：沒付的、$0 的、轉換來的卡。
    const d = await createStudent(classroomId, { name: "D" });
    await createStudentCard(d.id, card.id, { finalPrice: 2000, isPaid: false });
    const free = await createStudentCard(d.id, card.id, { finalPrice: 0, isPaid: false });
    const converted = await createStudentCard(d.id, card.id, { finalPrice: 1500, isPaid: false, origin: "CONVERSION" });
    await prisma.studentCard.updateMany({
      where: { id: { in: [free.id, converted.id] } },
      data: { isPaid: true, paidAt: now, paidByUserId: 1, paymentMethod: "CASH" },
    });

    const body = await (await get(`?month=${month}`)).json();
    expect(body.items.map((i: { student: { name: string }; kind: string; amount: number }) => [i.student.name, i.kind, i.amount])).toEqual([
      ["C", "enrollment", 3200],
      ["B", "dropIn", 350],
      ["A", "card", 2000],
    ]);
    expect(body.items[1]).toMatchObject({ what: "Bachata 單堂・學生價", paymentMethod: "TRANSFER", receiver: { name: "林老師" } });
    expect(body.items[0].what).toBe("Bachata 整期");
    expect(body.items[2].what).toMatch(/^進階6堂 #A\d{4}$/);
    expect(body.total).toBe(5550);
    expect(body.holders).toEqual([
      { userId: teacher.id, name: "林老師", total: 3550, cash: 1, transfer: 1, count: 2 },
      { userId: 1, name: expect.any(String), total: 2000, cash: 1, transfer: 0, count: 1 },
    ]);
  });

  it("只列那個月確認收款的；別間教室的看不到", async () => {
    const card = await createCard(classroomId);
    const s = await createStudent(classroomId);
    const old = await createStudentCard(s.id, card.id, { finalPrice: 999, isPaid: false });
    await prisma.studentCard.update({
      where: { id: old.id },
      data: { isPaid: true, paidAt: new Date(now.getTime() - 40 * 86_400_000), paidByUserId: 1, paymentMethod: "CASH" },
    });

    const other = await createClassroom({ name: "別間", email: "other@test.local" });
    const otherCard = await createCard(other.id);
    const otherStudent = await createStudent(other.id);
    const theirs = await createStudentCard(otherStudent.id, otherCard.id, { finalPrice: 500, isPaid: false });
    await prisma.studentCard.update({
      where: { id: theirs.id },
      data: { isPaid: true, paidAt: now, paidByUserId: 2, paymentMethod: "CASH" },
    });

    const body = await (await get()).json();
    expect(body).toMatchObject({ month, total: 0, items: [], holders: [] });
  });

  it("月份格式不對 → 400", async () => {
    expect((await get("?month=2026-13")).status).toBe(400);
    expect((await get("?month=abc")).status).toBe(400);
  });
});
