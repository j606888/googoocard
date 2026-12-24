import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import prisma from "@/lib/prisma";
import {
  resetDb,
  createClassroom,
  createStudent,
  createCard,
  createStudentCard,
  createLesson,
} from "../factories";
import { refreshNeedsRenewalTag } from "@/service/studentTag";

// 保留真實的 flex builders，只攔截外呼：測試絕不可打到真實 LINE API
// （CI 沒有正式 token，而且會真的發訊息給學生）。
const { pushes, pushResult } = vi.hoisted(() => ({
  pushes: [] as { to: string; messages: Record<string, unknown>[] }[],
  pushResult: { ok: true },
}));
vi.mock("@/lib/line", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/line")>();
  return {
    ...actual,
    pushMessage: async (to: string, messages: Record<string, unknown>[]) => {
      pushes.push({ to, messages });
      return pushResult.ok;
    },
  };
});

import { GET } from "@/app/api/cron/renewal-reminders/route";

const SECRET = "test-cron-secret";
const DAY = 24 * 60 * 60 * 1000;

let classroomId: number;
let cardId: number;
let lessonId: number;
let prevSecret: string | undefined;

function cronRequest({ secret = SECRET, dryRun = false, classroomIds = "" } = {}) {
  const query = [dryRun ? "dryRun=1" : "", classroomIds ? `classroomIds=${classroomIds}` : ""].filter(Boolean).join("&");
  const url = `http://test.local/api/cron/renewal-reminders${query ? `?${query}` : ""}`;
  return new Request(url, {
    ...(secret === "" ? {} : { headers: { authorization: `Bearer ${secret}` } }),
  });
}

/** 幾天前來上過一堂課。 */
async function attended(studentId: number, daysAgo: number) {
  const startTime = new Date(Date.now() - daysAgo * DAY);
  const period = await prisma.lessonPeriod.create({
    data: { lessonId, startTime, endTime: new Date(startTime.getTime() + 60 * 60 * 1000) },
  });
  await prisma.attendanceRecord.create({ data: { lessonPeriodId: period.id, studentId } });
}

/** 一位綁好 LINE、課卡剛好用完、tag 也刷新過的學生；預設 3 天前來上過課（`lastAttendedDaysAgo: null` = 從沒來過）。 */
async function exhaustedStudent(
  name = "Student",
  opts: { totalSessions?: number; lastAttendedDaysAgo?: number | null } = {},
) {
  const student = await createStudent(classroomId, { name });
  await prisma.student.update({
    where: { id: student.id },
    data: { lineUserId: `line-${student.id}` },
  });
  const total = opts.totalSessions ?? 6;
  await createStudentCard(student.id, cardId, {
    remainingSessions: 0,
    totalSessions: total,
  });
  await refreshNeedsRenewalTag(student.id, classroomId);
  const daysAgo = opts.lastAttendedDaysAgo === undefined ? 3 : opts.lastAttendedDaysAgo;
  if (daysAgo !== null) await attended(student.id, daysAgo);
  return student;
}

beforeEach(async () => {
  await resetDb();
  pushes.length = 0;
  pushResult.ok = true;
  const classroom = await createClassroom();
  classroomId = classroom.id;
  const card = await createCard(classroomId, { name: "六堂卡", sessions: 6 });
  cardId = card.id;
  lessonId = (await createLesson(classroomId, { kind: "ongoing" })).lesson.id;

  prevSecret = process.env.CRON_SECRET;
  process.env.CRON_SECRET = SECRET;
  await prisma.classroom.update({ where: { id: classroomId }, data: { renewalReminderEnabled: true } });
});

afterEach(() => {
  process.env.CRON_SECRET = prevSecret;
});

describe("GET /api/cron/renewal-reminders — 授權", () => {
  it("沒帶 Authorization 回 401，且一則都不推", async () => {
    await exhaustedStudent();
    const res = await GET(cronRequest({ secret: "" }), { params: Promise.resolve({}) });

    expect(res.status).toBe(401);
    expect(pushes).toHaveLength(0);
  });

  it("secret 錯誤回 401", async () => {
    await exhaustedStudent();
    const res = await GET(cronRequest({ secret: "wrong" }), { params: Promise.resolve({}) });

    expect(res.status).toBe(401);
    expect(pushes).toHaveLength(0);
  });

  it("伺服器沒設 CRON_SECRET 時一律拒絕", async () => {
    await exhaustedStudent();
    delete process.env.CRON_SECRET;

    const res = await GET(cronRequest(), { params: Promise.resolve({}) });

    expect(res.status).toBe(401);
    expect(pushes).toHaveLength(0);
  });
});

describe("GET /api/cron/renewal-reminders — 推播名單", () => {
  async function run({ dryRun = false } = {}) {
    const res = await GET(cronRequest({ dryRun }), { params: Promise.resolve({}) });
    expect(res.status).toBe(200);
    return res.json();
  }

  it("卡用完 + 已綁 LINE + 教室啟用 → 推一則並落一筆紀錄", async () => {
    const student = await exhaustedStudent("小明");

    const body = await run();

    expect(body).toMatchObject({ scanned: 1, sent: 1, failed: 0 });
    expect(pushes).toHaveLength(1);
    expect(pushes[0].to).toBe(`line-${student.id}`);
    expect(pushes[0].messages[0].altText).toBe("續卡提醒");
    expect(JSON.stringify(pushes[0].messages[0])).toContain("六堂卡");

    const reminders = await prisma.renewalReminder.findMany();
    expect(reminders).toHaveLength(1);
    expect(reminders[0].studentId).toBe(student.id);
    expect(reminders[0].studentCardId).not.toBeNull();
  });

  it("沒綁 LINE 的學生不推", async () => {
    const student = await createStudent(classroomId, { name: "沒綁" });
    await createStudentCard(student.id, cardId, { remainingSessions: 0 });
    await refreshNeedsRenewalTag(student.id, classroomId);

    const body = await run();

    expect(body).toMatchObject({ scanned: 0, sent: 0 });
    expect(pushes).toHaveLength(0);
  });

  it("還有剩餘堂數不推", async () => {
    const student = await createStudent(classroomId, { name: "還有堂數" });
    await prisma.student.update({
      where: { id: student.id },
      data: { lineUserId: "line-x" },
    });
    await createStudentCard(student.id, cardId, { remainingSessions: 2 });
    await refreshNeedsRenewalTag(student.id, classroomId);

    expect(await run()).toMatchObject({ scanned: 0, sent: 0 });
  });

  it("單堂卡用完不算需要續卡", async () => {
    await exhaustedStudent("單堂", { totalSessions: 1 });

    expect(await run()).toMatchObject({ scanned: 0, sent: 0 });
    expect(pushes).toHaveLength(0);
  });

  it("同卡種有較新的未用完卡就不推", async () => {
    const student = await exhaustedStudent("又買了");
    await createStudentCard(student.id, cardId, {
      remainingSessions: 6,
      createdAt: new Date(Date.now() + 1000),
    });

    expect(await run()).toMatchObject({ scanned: 0, sent: 0 });
  });

  it("教室已封存不推", async () => {
    await exhaustedStudent();
    await prisma.classroom.update({
      where: { id: classroomId },
      data: { deletedAt: new Date() },
    });

    expect(await run()).toMatchObject({ scanned: 0, sent: 0 });
    expect(pushes).toHaveLength(0);
  });

  it("一位學生幾天提醒一次照教室的設定", async () => {
    const student = await exhaustedStudent();
    await prisma.renewalReminder.create({ data: { studentId: student.id, sentAt: new Date(Date.now() - 10 * DAY) } });
    expect(await run()).toMatchObject({ scanned: 0 });
    await prisma.classroom.update({ where: { id: classroomId }, data: { reminderCooldownDays: 7 } });
    expect(await run()).toMatchObject({ scanned: 1, sent: 1 });
  });

  it("因為到期停用的卡不發「堂數用完」", async () => {
    const student = await createStudent(classroomId, { name: "到期" });
    await prisma.student.update({ where: { id: student.id }, data: { lineUserId: "line-x" } });
    const card = await createStudentCard(student.id, cardId, { remainingSessions: 3 });
    await prisma.studentCard.update({
      where: { id: card.id },
      data: { validUntil: new Date(Date.now() - 3 * DAY), expiredAt: new Date(Date.now() - DAY) },
    });
    await refreshNeedsRenewalTag(student.id, classroomId);
    await attended(student.id, 5);
    expect(await prisma.studentTag.count({ where: { studentId: student.id } })).toBe(1);
    expect(await run()).toMatchObject({ scanned: 0, sent: 0 });
  });

  it("沒開續卡提醒的教室不推（預設就是關的）", async () => {
    await exhaustedStudent();
    await prisma.classroom.update({ where: { id: classroomId }, data: { renewalReminderEnabled: false } });

    expect(await run()).toMatchObject({ scanned: 0, sent: 0 });
    expect(pushes).toHaveLength(0);
  });

  it("tag 過期殘留時，複驗會擋下來", async () => {
    const student = await exhaustedStudent("補了卡但 tag 沒刷");
    // 直接補一張新卡、故意不呼叫 refreshNeedsRenewalTag：tag 還掛著。
    await createStudentCard(student.id, cardId, {
      remainingSessions: 6,
      createdAt: new Date(Date.now() + 1000),
    });

    expect(await run()).toMatchObject({ scanned: 0, sent: 0 });
  });
});

describe("GET /api/cron/renewal-reminders — 冷卻期", () => {
  async function run() {
    const res = await GET(cronRequest(), { params: Promise.resolve({}) });
    return res.json();
  }

  it("14 天內推過就不再推", async () => {
    const student = await exhaustedStudent();
    await prisma.renewalReminder.create({
      data: { studentId: student.id, sentAt: new Date(Date.now() - 13 * DAY) },
    });

    expect(await run()).toMatchObject({ scanned: 0, sent: 0 });
    expect(pushes).toHaveLength(0);
  });

  it("超過 14 天就再推一次", async () => {
    const student = await exhaustedStudent();
    await prisma.renewalReminder.create({
      data: { studentId: student.id, sentAt: new Date(Date.now() - 15 * DAY) },
    });

    expect(await run()).toMatchObject({ scanned: 1, sent: 1 });
    expect(await prisma.renewalReminder.count()).toBe(2);
  });

  it("連跑兩次只會推一次", async () => {
    await exhaustedStudent();

    expect(await run()).toMatchObject({ sent: 1 });
    expect(await run()).toMatchObject({ scanned: 0, sent: 0 });
    expect(pushes).toHaveLength(1);
  });
});

describe("GET /api/cron/renewal-reminders — 推播失敗與 dry run", () => {
  it("推播失敗不落紀錄，下一輪還會再試", async () => {
    await exhaustedStudent();
    pushResult.ok = false;

    const res = await GET(cronRequest(), { params: Promise.resolve({}) });
    expect(await res.json()).toMatchObject({ scanned: 1, sent: 0, failed: 1 });
    expect(await prisma.renewalReminder.count()).toBe(0);

    pushResult.ok = true;
    const retry = await GET(cronRequest(), { params: Promise.resolve({}) });
    expect(await retry.json()).toMatchObject({ sent: 1 });
  });

  it("dryRun 回名單但不推、不寫", async () => {
    const student = await exhaustedStudent("小明");

    const res = await GET(cronRequest({ dryRun: true }), { params: Promise.resolve({}) });
    const body = await res.json();

    expect(body.dryRun).toBe(true);
    expect(body.scanned).toBe(1);
    expect(body.candidates[0]).toMatchObject({
      studentId: student.id,
      studentName: "小明",
      cardName: "六堂卡",
    });
    expect(pushes).toHaveLength(0);
    expect(await prisma.renewalReminder.count()).toBe(0);
  });
});

describe("GET /api/cron/renewal-reminders — 太久沒來的不推", () => {
  async function run(opts: { dryRun?: boolean; classroomIds?: string } = {}) {
    const res = await GET(cronRequest(opts), { params: Promise.resolve({}) });
    expect(res.status).toBe(200);
    return res.json();
  }

  it("最後一次上課超過 30 天 → 不推，dryRun 列在 inactive", async () => {
    const gone = await exhaustedStudent("離開很久", { lastAttendedDaysAgo: 31 });
    const here = await exhaustedStudent("還在上", { lastAttendedDaysAgo: 29 });

    const dry = await run({ dryRun: true });
    expect(dry.candidates.map((c: { studentId: number }) => c.studentId)).toEqual([here.id]);
    expect(dry.inactive).toHaveLength(1);
    expect(dry.inactive[0]).toMatchObject({ studentId: gone.id, studentName: "離開很久", cardName: "六堂卡" });
    expect(dry.inactive[0].lastAttendedAt).not.toBeNull();

    expect(await run()).toMatchObject({ scanned: 1, sent: 1 });
    expect(pushes.map((p) => p.to)).toEqual([`line-${here.id}`]);
  });

  it("從沒上過課的不推", async () => {
    await exhaustedStudent("只買卡沒來", { lastAttendedDaysAgo: null });

    const dry = await run({ dryRun: true });
    expect(dry.candidates).toHaveLength(0);
    expect(dry.inactive[0].lastAttendedAt).toBeNull();
    expect(await run()).toMatchObject({ scanned: 0, sent: 0 });
  });

  it("排在未來的時段不算來過", async () => {
    const student = await exhaustedStudent("預排", { lastAttendedDaysAgo: 40 });
    await attended(student.id, -2);

    expect(await run()).toMatchObject({ scanned: 0, sent: 0 });
  });
});

describe("GET /api/cron/renewal-reminders — dryRun 指定教室", () => {
  it("沒開也能用 classroomIds 先看名單，而且不推", async () => {
    const student = await exhaustedStudent("小明");
    await prisma.classroom.update({ where: { id: classroomId }, data: { renewalReminderEnabled: false } });

    const res = await GET(cronRequest({ dryRun: true, classroomIds: String(classroomId) }), {
      params: Promise.resolve({}),
    });
    const body = await res.json();

    expect(body.candidates.map((c: { studentId: number }) => c.studentId)).toEqual([student.id]);
    expect(pushes).toHaveLength(0);
    expect(await prisma.renewalReminder.count()).toBe(0);
  });

  it("實跑不理 classroomIds，只看教室的開關", async () => {
    await exhaustedStudent();
    await prisma.classroom.update({ where: { id: classroomId }, data: { renewalReminderEnabled: false } });

    const res = await GET(cronRequest({ classroomIds: String(classroomId) }), { params: Promise.resolve({}) });

    expect(await res.json()).toMatchObject({ scanned: 0, sent: 0 });
    expect(pushes).toHaveLength(0);
  });
});
