import { describe, it, expect, beforeEach, vi } from "vitest";
import prisma from "@/lib/prisma";
import {
  resetDb,
  createClassroom,
  createCard,
  createLesson,
  createStudent,
  createStudentCard,
  routeParams,
} from "../factories";

const { mockAuth } = vi.hoisted(() => ({ mockAuth: vi.fn() }));
vi.mock("@/lib/auth", () => ({ decodeAuthToken: mockAuth }));

import { GET } from "@/app/api/teachers/[id]/pay/route";

const request = (id: number, month: string) =>
  GET(new Request(`http://test/api/teachers/${id}/pay?month=${month}`), routeParams({ id: String(id) }));

async function addPeriod(lessonId: number, start: string, taken = true) {
  const startTime = new Date(start);
  return prisma.lessonPeriod.create({
    data: {
      lessonId,
      startTime,
      endTime: new Date(startTime.getTime() + 60 * 60 * 1000),
      attendanceTakenAt: taken ? startTime : null,
    },
  });
}

describe("GET /api/teachers/:id/pay", () => {
  let classroomId: number;

  beforeEach(async () => {
    await resetDb();
    const classroom = await createClassroom();
    classroomId = classroom.id;
    mockAuth.mockResolvedValue({ userId: classroom.ownerId, classroomId, role: "owner" });
  });

  it("照分潤規則算這個月已點名的每一堂，一天一張、新的在上；沒設分潤的課另外列", async () => {
    const charlene = await prisma.teacher.create({ data: { classroomId, name: "Charlene" } });
    const { lesson } = await createLesson(classroomId, { name: "Bachata Lv2" });
    await prisma.lesson.update({
      where: { id: lesson.id },
      data: {
        teachers: { create: { teacherId: charlene.id } },
        revenueSplit: {
          steps: [
            { label: "Charlene", teacherId: charlene.id, basis: "total", num: 1, den: 3, amount: null },
            { label: "場地費", teacherId: null, basis: "fixed", num: null, den: null, amount: 500 },
          ],
          remainderLabel: "台南水庫",
        },
      },
    });
    const { lesson: unsplit } = await createLesson(classroomId, { name: "Salsa" });
    await prisma.lessonTeacher.create({ data: { lessonId: unsplit.id, teacherId: charlene.id } });

    // 台北 12/1、12/15 晚上；11 月底那堂、還沒點名那堂都不算。
    const dec1 = await addPeriod(lesson.id, "2026-12-01T11:30:00Z");
    const dec15 = await addPeriod(lesson.id, "2026-12-15T11:30:00Z");
    const nov = await addPeriod(lesson.id, "2026-11-30T11:30:00Z");
    await addPeriod(lesson.id, "2026-12-22T11:30:00Z", false);
    const salsa = await addPeriod(unsplit.id, "2026-12-06T07:00:00Z");

    const card = await createCard(classroomId);
    const a = await createStudent(classroomId, { name: "A" });
    const b = await createStudent(classroomId, { name: "B" });
    const cardA = await createStudentCard(a.id, card.id, { finalPrice: 3000, totalSessions: 4 }); // $750/堂
    const cardB = await createStudentCard(b.id, card.id, { finalPrice: 2000, totalSessions: 4 }); // $500/堂
    for (const [period, student, studentCardId] of [
      [dec1, a, cardA.id],
      [dec15, a, cardA.id],
      [dec15, b, cardB.id],
      [nov, a, cardA.id],
      [salsa, b, cardB.id],
    ] as const) {
      await prisma.attendanceRecord.create({
        data: { lessonPeriodId: period.id, studentId: student.id, studentCardId },
      });
    }

    const res = await request(charlene.id, "2026-12");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.total).toBe(250 + 416);
    expect(body.periodCount).toBe(2);
    expect(body.days.map((d: { date: string; total: number }) => [d.date, d.total])).toEqual([
      ["2026-12-15", 416],
      ["2026-12-01", 250],
    ]);
    expect(body.days[0].periods[0]).toMatchObject({
      lessonName: "Bachata Lv2",
      attendeeCount: 2,
      income: 1250,
      amount: 416,
      formulas: ["總收入 × 1/3（33%）"],
    });
    expect(body.unsplitLessons).toEqual([{ id: unsplit.id, name: "Salsa", hasSplit: false }]);
  });

  it("別的教室的老師 → 404", async () => {
    const other = await createClassroom({ name: "Other", email: "other@test.local" });
    const stranger = await prisma.teacher.create({ data: { classroomId: other.id, name: "X" } });
    expect((await request(stranger.id, "2026-12")).status).toBe(404);
  });
});
