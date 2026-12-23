import { describe, it, expect, beforeEach, vi } from "vitest";
import prisma from "@/lib/prisma";
import { resetDb, createClassroom, createMember, createStudent, createLesson, createLocation } from "../factories";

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

import { sendLessonReminders } from "@/service/lessonReminders";
import { GET as CRON } from "@/app/api/cron/lesson-reminders/route";

const MIN = 60 * 1000;
const NOW = new Date("2026-12-10T11:00:00Z"); // 台北 19:00

async function staff(classroomId: number, email: string, token: string) {
  const user = await createMember(classroomId, { email, name: email });
  await prisma.pushToken.create({ data: { userId: user.id, token, platform: "ios" } });
  const teacher = await prisma.teacher.create({ data: { name: email, classroomId, userId: user.id } });
  return { user, teacher };
}

async function setup() {
  const classroom = await createClassroom();
  const location = await createLocation(classroom.id, { name: "台南" });
  const { lesson } = await createLesson(classroom.id, { name: "Lindy 初階", locationId: location.id });
  const teacher = await staff(classroom.id, "t@test.local", "ExponentPushToken[teacher]");
  const helper = await staff(classroom.id, "h@test.local", "ExponentPushToken[helper]");
  // 同教室但不是這堂課的人：不該收到。
  await staff(classroom.id, "other@test.local", "ExponentPushToken[other]");
  await prisma.lessonTeacher.create({ data: { lessonId: lesson.id, teacherId: teacher.teacher.id } });
  await prisma.lessonAssistant.create({ data: { lessonId: lesson.id, teacherId: helper.teacher.id } });
  return { classroom, lesson, teacher, helper };
}

const period = (lessonId: number, startMinFromNow: number, lengthMin = 90) =>
  prisma.lessonPeriod.create({
    data: {
      lessonId,
      startTime: new Date(NOW.getTime() + startMinFromNow * MIN),
      endTime: new Date(NOW.getTime() + (startMinFromNow + lengthMin) * MIN),
    },
  });

const recipients = () => expo.sent.map((m) => m.to).sort();

describe("lesson reminders", () => {
  beforeEach(async () => {
    await resetDb();
    expo.sent = [];
  });

  it("上課前 30 分鐘內：只推給這堂課的老師與小幫手，而且只推一次", async () => {
    const { lesson } = await setup();
    const p = await period(lesson.id, 25); // 19:25 開始
    const student = await createStudent(lesson.classroomId);
    await prisma.periodBooking.create({ data: { lessonPeriodId: p.id, studentId: student.id } });

    const result = await sendLessonReminders(NOW);
    expect(result).toEqual({ lessonStart: 1, attendanceDue: 0, checkout: 0, usualUnopened: 0, studentLesson: 0 });
    expect(recipients()).toEqual(["ExponentPushToken[helper]", "ExponentPushToken[teacher]"]);
    expect(expo.sent[0].title).toBe("快上課了：Lindy 初階");
    expect(expo.sent[0].body).toBe("19:25–20:55 · 台南 · 預計 1 人");
    expect(expo.sent[0].data).toMatchObject({
      type: "LESSON_START",
      path: `/lessons/${lesson.id}/periods/${p.id}/check`,
    });

    expo.sent = [];
    expect(await sendLessonReminders(new Date(NOW.getTime() + 5 * MIN))).toEqual({ lessonStart: 0, attendanceDue: 0, checkout: 0, usualUnopened: 0, studentLesson: 0 });
    expect(expo.sent).toHaveLength(0);
  });

  it("還沒到 30 分鐘前、或已經開始的時段不推", async () => {
    const { lesson } = await setup();
    await period(lesson.id, 31);
    await period(lesson.id, -1);
    expect((await sendLessonReminders(NOW)).lessonStart).toBe(0);
  });

  it("下課 15 分鐘後還沒點名才推，附自助簽到人數；點過名的不推", async () => {
    const { lesson } = await setup();
    const due = await period(lesson.id, -110, 90); // 20 分鐘前下課
    const early = await period(lesson.id, -100, 90); // 10 分鐘前下課：還不推
    const taken = await period(lesson.id, -120, 90);
    await prisma.lessonPeriod.update({ where: { id: taken.id }, data: { attendanceTakenAt: NOW } });
    const student = await createStudent(lesson.classroomId);
    await prisma.attendanceRecord.create({
      data: { studentId: student.id, lessonPeriodId: due.id, source: "STUDENT" },
    });

    const result = await sendLessonReminders(NOW);
    expect(result.attendanceDue).toBe(1);
    // 這位沒有課卡，同一輪也會發「下課結帳」，兩則先後不一定。
    const dueReminders = expo.sent.filter((m) => m.data?.type === "ATTENDANCE_DUE");
    expect(dueReminders[0].title).toBe("還沒點名：Lindy 初階");
    expect(dueReminders[0].body).toBe("17:10–18:40 已經下課，1 人自助簽到了");

    const reloaded = await prisma.lessonPeriod.findUniqueOrThrow({ where: { id: early.id } });
    expect(reloaded.attendanceReminderSentAt).toBeNull();
  });

  it("下課超過 3 小時的舊時段不補推（上線當下不會一次推一堆）", async () => {
    const { lesson } = await setup();
    await period(lesson.id, -60 * 24, 90);
    expect((await sendLessonReminders(NOW)).attendanceDue).toBe(0);
  });

  it("把這類關掉的人不推；手動結束的課不推", async () => {
    const { lesson, teacher } = await setup();
    await prisma.notificationPreference.create({
      data: { userId: teacher.user.id, classroomId: lesson.classroomId, type: "LESSON_START", scope: "OFF" },
    });
    await period(lesson.id, 20);
    await sendLessonReminders(NOW);
    expect(recipients()).toEqual(["ExponentPushToken[helper]"]);

    const { lesson: ended } = await createLesson(lesson.classroomId, { name: "Ended" });
    await prisma.lesson.update({ where: { id: ended.id }, data: { endedAt: NOW } });
    await prisma.lessonTeacher.create({ data: { lessonId: ended.id, teacherId: teacher.teacher.id } });
    await period(ended.id, 10);
    expect((await sendLessonReminders(NOW)).lessonStart).toBe(0);
  });

  it("排程路由要 CRON_SECRET", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret-s3cret-s3cret");
    const bad = await CRON(new Request("http://x/api/cron/lesson-reminders"), { params: Promise.resolve({}) });
    expect(bad.status).toBe(401);
    const ok = await CRON(
      new Request("http://x/api/cron/lesson-reminders", { headers: { authorization: "Bearer s3cret-s3cret-s3cret" } }),
      { params: Promise.resolve({}) }
    );
    expect(ok.status).toBe(200);
    vi.unstubAllEnvs();
  });
});
