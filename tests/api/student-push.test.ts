import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import prisma from "@/lib/prisma";
import {
  resetDb,
  createCard,
  createClassroom,
  createLesson,
  createLocation,
  createStudent,
  createStudentCard,
  routeParams,
} from "../factories";

// 兩個對外管道都攔下：測試絕不可真的發推播、也不可打到 LINE。
const out = vi.hoisted(() => ({
  expo: [] as { to: string; title: string; body: string; data?: Record<string, unknown> }[],
  line: [] as string[],
  ticket: { status: "ok", id: "t" } as Record<string, unknown>,
}));
vi.mock("@/lib/expoPush", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/expoPush")>()),
  sendExpoPush: async (messages: typeof out.expo) => {
    out.expo.push(...messages);
    return messages.map(() => out.ticket);
  },
}));
vi.mock("@/lib/line", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/line")>()),
  pushMessage: async (to: string) => {
    out.line.push(to);
    return true;
  },
}));

import { DELETE, POST } from "@/app/api/student-app/push-tokens/route";
import { generateAppToken } from "@/lib/auth";
import { generateStudentToken } from "@/lib/studentToken";
import { sendStudentLessonReminders } from "@/service/studentReminders";
import { scanRenewalCandidates, sendRenewalReminders } from "@/service/renewalReminder";
import { refreshNeedsRenewalTag } from "@/service/studentTag";

const MIN = 60 * 1000;
const NOW = new Date("2026-12-10T11:00:00Z"); // 台北 19:00
const phone = (name: string) => `ExponentPushToken[${name}]`;

const call = (handler: typeof POST, method: string, bearer: string, body: unknown) =>
  handler(
    new Request("http://test.local/x", {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${bearer}` },
      body: JSON.stringify(body),
    }),
    routeParams({})
  );

/** 綁好 LINE 的學生；app = 有裝 App。 */
async function lineStudent(classroomId: number, name: string, { app = true, line = `U-${name}` } = {}) {
  const student = await createStudent(classroomId, { name });
  await prisma.student.update({ where: { id: student.id }, data: { lineUserId: line } });
  if (app)
    await prisma.studentPushToken.upsert({
      where: { token: phone(line) },
      create: { token: phone(line), lineUserId: line, platform: "ios" },
      update: {},
    });
  return student;
}

const period = (lessonId: number, startMin: number, taken = false) =>
  prisma.lessonPeriod.create({
    data: {
      lessonId,
      startTime: new Date(NOW.getTime() + startMin * MIN),
      endTime: new Date(NOW.getTime() + (startMin + 60) * MIN),
      attendanceTakenAt: taken ? NOW : null,
    },
  });
const attend = (lessonPeriodId: number, studentId: number) =>
  prisma.attendanceRecord.create({ data: { lessonPeriodId, studentId } });
const book = (lessonPeriodId: number, studentId: number) =>
  prisma.periodBooking.create({ data: { lessonPeriodId, studentId } });
const recipients = () => out.expo.map((m) => m.to).sort();

beforeEach(async () => {
  await resetDb();
  out.expo = [];
  out.line = [];
  out.ticket = { status: "ok", id: "t" };
});
afterEach(() => vi.unstubAllEnvs());

describe("學生的推播 token", () => {
  it("註冊、換 LINE 帳號改掛、只能刪自己的", async () => {
    const a = generateStudentToken({ lineUserId: "Ua" });
    const b = generateStudentToken({ lineUserId: "Ub" });
    const body = { token: phone("p"), platform: "ios" };
    expect((await call(POST, "POST", a, body)).status).toBe(200);
    expect((await call(POST, "POST", b, body)).status).toBe(200);
    expect(await prisma.studentPushToken.findMany({ select: { lineUserId: true } })).toEqual([{ lineUserId: "Ub" }]);

    await call(DELETE, "DELETE", a, { token: phone("p") });
    expect(await prisma.studentPushToken.count()).toBe(1);
    await call(DELETE, "DELETE", b, { token: phone("p") });
    expect(await prisma.studentPushToken.count()).toBe(0);
  });

  it("老師的 token 不能用", async () => {
    await createClassroom();
    const res = await call(POST, "POST", generateAppToken(1), { token: phone("p"), platform: "ios" });
    expect(res.status).toBe(401);
  });
});

describe("學生上課提醒", () => {
  async function setup() {
    const classroom = await createClassroom();
    const location = await createLocation(classroom.id, { name: "台南" });
    const { lesson } = await createLesson(classroom.id, { name: "Lindy 初階", locationId: location.id });
    return { classroom, lesson };
  }

  it("推給登記會來的和最近兩堂來過的，只推一次，不走 LINE", async () => {
    const { classroom, lesson } = await setup();
    const [booked, regular, old, noApp] = await Promise.all([
      lineStudent(classroom.id, "booked"),
      lineStudent(classroom.id, "regular"),
      lineStudent(classroom.id, "old"),
      lineStudent(classroom.id, "noApp", { app: false }),
    ]);
    const past = [await period(lesson.id, -30000, true), await period(lesson.id, -20000, true), await period(lesson.id, -10000, true)];
    await attend(past[0].id, old.id);
    await attend(past[1].id, regular.id);
    await attend(past[2].id, noApp.id);
    const p = await period(lesson.id, 55);
    await book(p.id, booked.id);

    expect(await sendStudentLessonReminders(NOW)).toBe(2);
    expect(recipients()).toEqual([phone("U-booked"), phone("U-regular")]);
    expect(out.expo[0]).toMatchObject({
      title: "等一下上課：Lindy 初階",
      body: "19:55–20:55 · 台南 · 到教室後點這裡簽到",
      data: { audience: "student", path: "/liff/checkin" },
    });
    expect(out.line).toEqual([]);

    expect(await sendStudentLessonReminders(new Date(NOW.getTime() + 5 * MIN))).toBe(0);
    expect(out.expo).toHaveLength(2);
  });

  it("還沒到一小時前、點過名、手動結束的課不推", async () => {
    const { classroom, lesson } = await setup();
    const s = await lineStudent(classroom.id, "s");
    await book((await period(lesson.id, 61)).id, s.id);
    await book((await period(lesson.id, 30, true)).id, s.id);
    const { lesson: ended } = await createLesson(classroom.id, { name: "Ended" });
    await prisma.lesson.update({ where: { id: ended.id }, data: { endedAt: NOW } });
    await book((await period(ended.id, 30)).id, s.id);
    expect(await sendStudentLessonReminders(NOW)).toBe(0);
  });

  it("請假的（就算上週有來）、已經簽到的、封存的不推", async () => {
    const { classroom, lesson } = await setup();
    const [away, here, archived] = await Promise.all([
      lineStudent(classroom.id, "away"),
      lineStudent(classroom.id, "here"),
      lineStudent(classroom.id, "archived"),
    ]);
    const last = await period(lesson.id, -10000, true);
    const p = await period(lesson.id, 30);
    for (const s of [away, here, archived]) await attend(last.id, s.id);
    const enrollment = await prisma.lessonEnrollment.create({
      data: { lessonId: lesson.id, studentId: away.id, price: 1000, sessions: 4 },
    });
    await prisma.periodLeave.create({ data: { enrollmentId: enrollment.id, lessonPeriodId: p.id } });
    await attend(p.id, here.id);
    await prisma.student.update({ where: { id: archived.id }, data: { archivedAt: NOW } });
    expect(await sendStudentLessonReminders(NOW)).toBe(0);
    expect(out.expo).toEqual([]);
  });

  it("一個 LINE 綁兩位學生只收一則，寫出兩個名字", async () => {
    const { classroom, lesson } = await setup();
    const a = await lineStudent(classroom.id, "哥哥", { line: "Uparent" });
    const b = await lineStudent(classroom.id, "妹妹", { line: "Uparent" });
    const p = await period(lesson.id, 30);
    await book(p.id, a.id);
    await book(p.id, b.id);
    await sendStudentLessonReminders(NOW);
    expect(out.expo).toHaveLength(1);
    expect(out.expo[0].body).toContain("哥哥、妹妹");
  });

  it("staging 不發", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_ENV", "staging");
    const { classroom, lesson } = await setup();
    const s = await lineStudent(classroom.id, "s");
    await book((await period(lesson.id, 30)).id, s.id);
    expect(await sendStudentLessonReminders(NOW)).toBe(0);
    expect(out.expo).toEqual([]);
  });
});

describe("續卡提醒：有 App 走 App，沒有才走 LINE", () => {
  async function exhausted(name: string, app: boolean) {
    const classroom = (await prisma.classroom.findFirst()) ?? (await createClassroom());
    await prisma.classroom.update({ where: { id: classroom.id }, data: { renewalReminderEnabled: true } });
    const student = await lineStudent(classroom.id, name, { app });
    const card = await createCard(classroom.id, { name: "六堂卡" });
    await createStudentCard(student.id, card.id, { remainingSessions: 0, totalSessions: 6 });
    await refreshNeedsRenewalTag(student.id, classroom.id);
    const { lesson } = await createLesson(classroom.id, { name: `課-${name}` });
    await attend((await period(lesson.id, -10000, true)).id, student.id);
    return student;
  }

  it("各收一則，不重複", async () => {
    const withApp = await exhausted("app", true);
    await exhausted("line", false);

    const { candidates } = await scanRenewalCandidates(NOW);
    expect(candidates.map((c) => c.channel).sort()).toEqual(["app", "line"]);

    expect(await sendRenewalReminders(NOW)).toEqual({ scanned: 2, sent: 2, failed: 0, viaApp: 1 });
    expect(recipients()).toEqual([phone("U-app")]);
    expect(out.expo[0].data).toEqual({ audience: "student", studentId: withApp.id, path: "/liff/plans" });
    expect(out.line).toEqual(["U-line"]);
    expect(await prisma.renewalReminder.count()).toBe(2);
  });

  it("App 已經刪掉：清掉 token，改走 LINE", async () => {
    await exhausted("gone", true);
    out.ticket = { status: "error", message: "x", details: { error: "DeviceNotRegistered" } };
    expect(await sendRenewalReminders(NOW)).toMatchObject({ sent: 1, viaApp: 0 });
    expect(out.line).toEqual(["U-gone"]);
    expect(await prisma.studentPushToken.count()).toBe(0);
  });
});
