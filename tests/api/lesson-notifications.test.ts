import { describe, it, expect, beforeEach, vi } from "vitest";
import prisma from "@/lib/prisma";
import { resetDb, createClassroom, createMember, createLesson } from "../factories";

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

import { lessonStaff, notifyLessonAssigned } from "@/service/lessonAssignment";
import { sendAttendanceOverdue } from "@/service/attendanceOverdue";

async function person(classroomId: number, email: string, role = "teacher") {
  const user = await createMember(classroomId, { email, name: email, role });
  await prisma.pushToken.create({ data: { userId: user.id, token: `ExponentPushToken[${email}]`, platform: "ios" } });
  const teacher = await prisma.teacher.create({ data: { name: email, classroomId, userId: user.id } });
  return { user, teacher };
}

describe("排課通知", () => {
  beforeEach(async () => {
    await resetDb();
    expo.sent = [];
  });

  it("只推給新排進來的人，自己排自己不推", async () => {
    const classroom = await createClassroom();
    const { lesson } = await createLesson(classroom.id, { name: "Lindy 初階" });
    const a = await person(classroom.id, "a@test.local");
    const b = await person(classroom.id, "b@test.local");
    const me = await person(classroom.id, "me@test.local");
    await prisma.lessonTeacher.create({ data: { lessonId: lesson.id, teacherId: a.teacher.id } });
    await prisma.lessonPeriod.create({
      data: { lessonId: lesson.id, startTime: new Date("2099-12-16T12:00:00Z"), endTime: new Date("2099-12-16T13:30:00Z") },
    });

    const before = await lessonStaff(lesson.id);
    await prisma.lessonAssistant.createMany({
      data: [
        { lessonId: lesson.id, teacherId: b.teacher.id },
        { lessonId: lesson.id, teacherId: me.teacher.id },
      ],
    });
    await notifyLessonAssigned(lesson.id, before, me.user.id);

    expect(expo.sent.map((m) => m.to)).toEqual(["ExponentPushToken[b@test.local]"]);
    expect(expo.sent[0]).toMatchObject({
      title: "你被排進「Lindy 初階」當小幫手",
      body: "下一堂 12/16（三）20:00",
      data: { type: "LESSON_ASSIGNED", path: `/lessons/${lesson.id}` },
    });
  });
});

describe("排課通知：舊課不推", () => {
  beforeEach(async () => {
    await resetDb();
    expo.sent = [];
  });

  it("補上已經沒有之後時段的課的老師，不推", async () => {
    const classroom = await createClassroom();
    const { lesson } = await createLesson(classroom.id, { name: "舊課", withPeriod: true }); // 2026-06 的時段
    const old = await person(classroom.id, "old@test.local");
    const added = await person(classroom.id, "added@test.local");
    await prisma.lessonTeacher.create({ data: { lessonId: lesson.id, teacherId: old.teacher.id } });
    const before = await lessonStaff(lesson.id);
    await prisma.lessonTeacher.create({ data: { lessonId: lesson.id, teacherId: added.teacher.id } });
    await notifyLessonAssigned(lesson.id, before, 9999);
    expect(expo.sent).toHaveLength(0);
  });
});

describe("昨天還沒點名", () => {
  beforeEach(async () => {
    await resetDb();
    expo.sent = [];
  });

  it("每間教室一則給管理員，同一堂只推一次；今天的、點過名的不算", async () => {
    const classroom = await createClassroom(); // owner
    const owner = await prisma.membership.findFirstOrThrow({ where: { classroomId: classroom.id } });
    await prisma.pushToken.create({ data: { userId: owner.userId, token: "ExponentPushToken[owner]", platform: "ios" } });
    await person(classroom.id, "t@test.local", "teacher");
    const { lesson } = await createLesson(classroom.id, { name: "Salsa" });
    const now = new Date("2026-12-11T01:00:00Z"); // 台北 12/11 09:00
    const mk = (start: string, end: string) =>
      prisma.lessonPeriod.create({ data: { lessonId: lesson.id, startTime: new Date(start), endTime: new Date(end) } });
    await mk("2026-12-10T12:00:00Z", "2026-12-10T13:30:00Z"); // 昨天 20:00
    const taken = await mk("2026-12-10T10:00:00Z", "2026-12-10T11:00:00Z");
    await prisma.lessonPeriod.update({ where: { id: taken.id }, data: { attendanceTakenAt: now } });
    await mk("2026-12-09T12:00:00Z", "2026-12-09T13:30:00Z"); // 前天：不算
    await mk("2026-12-11T00:00:00Z", "2026-12-11T00:30:00Z"); // 今天：不算

    expect(await sendAttendanceOverdue(now)).toEqual({ periods: 1, classrooms: 1 });
    expect(expo.sent.map((m) => m.to)).toEqual(["ExponentPushToken[owner]"]);
    expect(expo.sent[0]).toMatchObject({ title: "昨天有 1 堂還沒點名", body: "Salsa 20:00" });

    expect(await sendAttendanceOverdue(now)).toEqual({ periods: 0, classrooms: 0 });
  });
});
