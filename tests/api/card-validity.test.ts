import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import prisma from "@/lib/prisma";
import { createCard, createClassroom, createLesson, createMember, createStudent, createStudentCard, jsonRequest, resetDb, routeParams } from "../factories";

const auth = vi.hoisted(() => ({ userId: 0, classroomId: 0, role: "owner" }));
vi.mock("@/lib/auth", () => ({ decodeAuthToken: async () => auth }));
// 測試絕不可打到真實 LINE API。
const line = vi.hoisted(() => ({ sent: [] as { to: string; text: string }[], ok: true }));
vi.mock("@/lib/line", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/line")>()),
  pushMessage: async (to: string, messages: unknown[]) => {
    line.sent.push({ to, text: JSON.stringify(messages) });
    return line.ok;
  },
}));

import { POST as buyCard } from "@/app/api/students/[id]/student-cards/route";
import { POST as transfer } from "@/app/api/students/[id]/student-cards/[studentCardId]/transfer/route";
import { PUT as putValidity } from "@/app/api/students/[id]/student-cards/[studentCardId]/validity/route";
import { GET as cronGet } from "@/app/api/cron/card-expiry/route";
import { GET as getReminders, PATCH as patchReminders } from "@/app/api/classroom-reminders/route";
import { PATCH as patchCard } from "@/app/api/cards/[id]/route";
import { keyFromDate, dateFromKey, usableOn } from "@/lib/cardValidity";
import { takeAttendance } from "@/domains/attendance/attendance.service";
import { expireOverdueCards, scanExpiringCards, sendExpiryReminders } from "@/service/cardExpiry";

const NOW = new Date("2026-12-10T04:00:00Z"); // 台北 12/10 中午
let classroomId: number;
let studentId: number;
let cardId: number;

const cardWith = async (validUntil: string | null, remainingSessions = 3) => {
  const card = await createStudentCard(studentId, cardId, { remainingSessions, isPaid: true });
  return prisma.studentCard.update({
    where: { id: card.id },
    data: { validUntil: validUntil ? dateFromKey(validUntil) : null, createdAt: new Date("2026-11-10T04:00:00Z") },
  });
};
const reload = (id: number) => prisma.studentCard.findUniqueOrThrow({ where: { id } });
const setValidity = (studentCardId: number, validUntil: string | null) =>
  putValidity(
    jsonRequest("PUT", { validUntil }),
    routeParams({ id: String(studentId), studentCardId: String(studentCardId) })
  );

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  await resetDb();
  line.sent.length = 0;
  line.ok = true;
  const classroom = await createClassroom();
  classroomId = auth.classroomId = classroom.id;
  auth.userId = classroom.ownerId;
  auth.role = "owner";
  studentId = (await createStudent(classroomId, { name: "小美" })).id;
  await prisma.student.update({ where: { id: studentId }, data: { lineUserId: "Ume" } });
  cardId = (await createCard(classroomId, { name: "六堂卡" })).id;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("課卡使用期限", () => {
  const buy = async () => {
    const res = await buyCard(
      jsonRequest("POST", { cardId, sessions: 6, price: 3000, isPaid: true }),
      routeParams({ id: String(studentId) })
    );
    expect(res.status).toBe(200);
    return prisma.studentCard.findFirstOrThrow({ orderBy: { id: "desc" } });
  };

  it("買卡時照方案的天數算；沒設就不限期；改方案不影響已經賣出的", async () => {
    expect((await buy()).validUntil).toBeNull();
    await prisma.card.update({ where: { id: cardId }, data: { validDays: 90 } });
    const sold = await buy();
    expect(keyFromDate(sold.validUntil!)).toBe("2027-03-10");
    await prisma.card.update({ where: { id: cardId }, data: { validDays: 30 } });
    expect(keyFromDate((await reload(sold.id)).validUntil!)).toBe("2027-03-10");
  });

  it("改方案沒帶 validDays 就不動它，帶 null 是拿掉", async () => {
    await prisma.card.update({ where: { id: cardId }, data: { validDays: 90 } });
    const patch = (extra: object) =>
      patchCard(jsonRequest("PATCH", { name: "六堂卡", price: 3000, sessions: 6, ...extra }), routeParams({ id: String(cardId) }));
    expect((await patch({})).status).toBe(200);
    expect((await prisma.card.findUniqueOrThrow({ where: { id: cardId } })).validDays).toBe(90);
    expect((await patch({ validDays: null })).status).toBe(200);
    expect((await prisma.card.findUniqueOrThrow({ where: { id: cardId } })).validDays).toBeNull();
  });

  it("最後一天還能用，隔天才停用；堂數不歸零、寫進動態、標「已經沒卡」", async () => {
    const last = await cardWith("2026-12-10");
    const over = await cardWith("2026-12-09");
    const unlimited = await cardWith(null, 0);
    expect(await expireOverdueCards(NOW)).toBe(1);
    expect((await reload(last.id)).expiredAt).toBeNull();
    expect((await reload(unlimited.id)).expiredAt).toBeNull();
    expect(await reload(over.id)).toMatchObject({ remainingSessions: 3, expiredAt: NOW });
    expect(await prisma.event.findMany({ where: { title: "課卡到期" } })).toHaveLength(1);
    expect(await prisma.studentTag.count()).toBe(0); // 還有一張能用

    expect(await expireOverdueCards(new Date("2026-12-10T16:10:00Z"))).toBe(1); // 台北 12/11 00:10
    expect(await prisma.studentTag.count()).toBe(1);
  });

  it("隔天才補點名：到期前那堂照樣扣，到期後那堂扣不到；手動停用的不行", async () => {
    const card = await cardWith("2026-12-09");
    const { lesson } = await createLesson(classroomId, { cardIds: [cardId] });
    const [before, after] = await Promise.all(
      ["2026-12-09T11:00:00Z", "2026-12-10T02:00:00Z"].map((start) =>
        prisma.lessonPeriod.create({
          data: { lessonId: lesson.id, startTime: new Date(start), endTime: new Date(new Date(start).getTime() + 3600_000) },
        })
      )
    );
    await expireOverdueCards(NOW);
    await takeAttendance({ lessonId: lesson.id, lessonPeriodId: before.id, studentIds: [studentId] });
    await takeAttendance({ lessonId: lesson.id, lessonPeriodId: after.id, studentIds: [studentId] });
    const cardOf = async (lessonPeriodId: number) =>
      (await prisma.attendanceRecord.findFirstOrThrow({ where: { lessonPeriodId } })).studentCardId;
    expect(await cardOf(before.id)).toBe(card.id);
    expect(await cardOf(after.id)).toBeNull();
    expect((await reload(card.id)).remainingSessions).toBe(2);

    // 期限還沒到就被老師停用的，補點名也不能用。
    expect(usableOn({ expiredAt: new Date("2026-12-05T04:00:00Z"), validUntil: dateFromKey("2026-12-09"), convertedToId: null, transferredToId: null }, "2026-12-01")).toBe(false);
  });

  it("到期的卡延長後能再用；手動停用的不行；不能設成過去的日期", async () => {
    const over = await cardWith("2026-12-09");
    await expireOverdueCards(NOW);
    expect((await setValidity(over.id, "2026-12-01")).status).toBe(400);
    expect((await setValidity(over.id, "2027-01-31")).status).toBe(200);
    expect(await reload(over.id)).toMatchObject({ expiredAt: null, remainingSessions: 3 });
    expect(await prisma.studentTag.count()).toBe(0);

    const stopped = await cardWith("2027-01-31");
    await prisma.studentCard.update({ where: { id: stopped.id }, data: { expiredAt: NOW } });
    expect((await setValidity(stopped.id, null)).status).toBe(400);
  });

  it("轉讓時期限跟著卡走", async () => {
    const card = await cardWith("2027-01-31");
    const target = await createStudent(classroomId, { name: "阿丁" });
    const res = await transfer(
      jsonRequest("POST", { toStudentId: target.id }),
      routeParams({ id: String(studentId), studentCardId: String(card.id) })
    );
    expect(res.status).toBe(200);
    const moved = await prisma.studentCard.findFirstOrThrow({ where: { studentId: target.id } });
    expect(keyFromDate(moved.validUntil!)).toBe("2027-01-31");
  });

  it("排程要有 CRON_SECRET", async () => {
    vi.stubEnv("CRON_SECRET", "s");
    const over = await cardWith("2026-12-09");
    const call = (secret: string) =>
      cronGet(new Request("http://test.local/x", { headers: { authorization: `Bearer ${secret}` } }), routeParams({}));
    expect((await call("wrong")).status).toBe(401);
    expect((await reload(over.id)).expiredAt).toBeNull();
    expect(await (await call("s")).json()).toEqual({ expired: 1 });
  });
});

describe("到期提醒", () => {
  const enable = () => prisma.classroom.update({ where: { id: classroomId }, data: { expiryReminderEnabled: true } });

  it("沒開就不發；開了之後 7 天內到期的發一次，同一位學生寫在同一則", async () => {
    await cardWith("2026-12-15");
    await cardWith("2026-12-17");
    await cardWith("2026-12-18"); // 第 8 天，還不用
    await cardWith("2026-12-15", 0); // 沒堂數
    expect(await sendExpiryReminders(NOW)).toMatchObject({ scanned: 0 });

    await enable();
    expect(await sendExpiryReminders(NOW)).toEqual({ scanned: 1, sent: 1, failed: 0 });
    expect(line.sent).toHaveLength(1);
    expect(line.sent[0].to).toBe("Ume");
    expect(line.sent[0].text).toContain("12/15");
    expect(line.sent[0].text).toContain("12/17");
    expect(await sendExpiryReminders(NOW)).toMatchObject({ scanned: 0 });
  });

  it("本來就只能用幾天的卡，剛買不會收到「快到期」", async () => {
    await enable();
    const card = await cardWith("2026-12-15");
    await prisma.studentCard.update({ where: { id: card.id }, data: { createdAt: new Date("2026-12-09T04:00:00Z") } });
    expect(await sendExpiryReminders(NOW)).toMatchObject({ scanned: 0 });
  });

  it("送失敗不算發過，明天再試", async () => {
    await enable();
    await cardWith("2026-12-15");
    line.ok = false;
    expect(await sendExpiryReminders(NOW)).toMatchObject({ sent: 0, failed: 1 });
    expect(await scanExpiringCards(NOW)).toHaveLength(1);
  });

  it("設定頁：只有管理員能看能改；關著也看得到會發給誰", async () => {
    await cardWith("2026-12-15");
    const get = () => getReminders(jsonRequest("GET"), routeParams({}));
    const res = await get();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.settings).toEqual({
      renewalReminderEnabled: false,
      reminderCooldownDays: 14,
      expiryReminderEnabled: false,
      expiryReminderDays: 7,
    });
    expect(body.expiry).toMatchObject([{ name: "小美", channel: "line" }]);

    const patch = (b: object) => patchReminders(jsonRequest("PATCH", b), routeParams({}));
    expect((await patch({ expiryReminderEnabled: true, expiryReminderDays: 3 })).status).toBe(200);
    expect((await (await get()).json()).expiry).toEqual([]);
    expect((await patch({ expiryReminderDays: 0 })).status).toBe(400);

    auth.userId = (await createMember(classroomId, { role: "teacher" })).id;
    auth.role = "teacher";
    expect((await get()).status).toBe(403);
    expect((await patch({ renewalReminderEnabled: true })).status).toBe(403);
  });
});
