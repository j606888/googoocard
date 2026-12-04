import { beforeEach, describe, expect, it, vi } from "vitest";
import prisma from "@/lib/prisma";
import {
  createCard,
  createClassroom,
  createLesson,
  createPendingAttendance,
  createStudent,
  jsonRequest,
  resetDb,
  routeParams,
} from "../factories";

const auth = vi.hoisted(() => ({ userId: 1, classroomId: 0 }));
vi.mock("@/lib/auth", () => ({ decodeAuthToken: async () => auth }));

import { DELETE as deleteLesson } from "@/app/api/lessons/[id]/route";
import { GET as getDeletion } from "@/app/api/lessons/[id]/deletion/route";
import { DELETE as deletePeriod } from "@/app/api/lessons/[id]/periods/[periodId]/route";

describe("刪除課程", () => {
  let lessonId: number;
  let periodId: number;
  let studentId: number;

  beforeEach(async () => {
    await resetDb();
    auth.classroomId = (await createClassroom()).id;
    const card = await createCard(auth.classroomId);
    const { lesson, period } = await createLesson(auth.classroomId, { cardIds: [card.id], withPeriod: true });
    lessonId = lesson.id;
    periodId = period!.id;
    studentId = (await createStudent(auth.classroomId)).id;
  });

  const params = () => routeParams({ id: String(lessonId) });
  const check = async () => (await getDeletion(jsonRequest("GET"), params())).json();
  const expectBlocked = async () => {
    const res = await deleteLesson(jsonRequest("DELETE"), params());
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("LESSON_IN_USE");
    // 整筆退回：課卡設定也還在（以前會先刪掉一半）。
    expect(await prisma.lesson.count()).toBe(1);
    expect(await prisma.lessonPeriod.count()).toBe(1);
    expect(await prisma.lessonCard.count()).toBe(1);
  };

  it("沒人上過：連同時段與預計會來一起刪", async () => {
    await prisma.periodBooking.create({ data: { lessonPeriodId: periodId, studentId } });
    expect(await check()).toMatchObject({ canDelete: true, periodCount: 1, bookedStudentCount: 1 });
    expect((await deleteLesson(jsonRequest("DELETE"), params())).status).toBe(200);
    expect(await prisma.lesson.count()).toBe(0);
    expect(await prisma.lessonPeriod.count()).toBe(0);
    expect(await prisma.periodBooking.count()).toBe(0);
    expect(await prisma.student.count()).toBe(1);
  });

  it("點過名（就算沒人來）→ 409", async () => {
    await prisma.lessonPeriod.update({ where: { id: periodId }, data: { attendanceTakenAt: new Date() } });
    expect(await check()).toMatchObject({ canDelete: false, takenPeriodCount: 1, checkedInPeriodCount: 0 });
    await expectBlocked();
  });

  it("有人簽到、還沒點名 → 課程與時段都刪不掉", async () => {
    await createPendingAttendance(periodId, studentId);
    expect(await check()).toMatchObject({ canDelete: false, takenPeriodCount: 0, checkedInPeriodCount: 1 });
    await expectBlocked();

    const res = await deletePeriod(
      jsonRequest("DELETE"),
      routeParams({ id: String(lessonId), periodId: String(periodId) })
    );
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("PERIOD_HAS_ATTENDANCE");
  });

  it("有整期報名 → 409，報名還在", async () => {
    await prisma.lessonEnrollment.create({ data: { lessonId, studentId, price: 1600, sessions: 5, isPaid: true } });
    expect(await check()).toMatchObject({ canDelete: false, enrollmentCount: 1 });
    await expectBlocked();
    expect(await prisma.lessonEnrollment.count()).toBe(1);
  });

  it("別間教室的課 → 404", async () => {
    const other = await createClassroom({ email: "other@test.local" });
    const { lesson } = await createLesson(other.id);
    const foreign = () => routeParams({ id: String(lesson.id) });
    expect((await getDeletion(jsonRequest("GET"), foreign())).status).toBe(404);
    expect((await deleteLesson(jsonRequest("DELETE"), foreign())).status).toBe(404);
  });
});
