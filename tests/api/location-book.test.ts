import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import prisma from "@/lib/prisma";
import type { LocationBook } from "@/service/locationBook";
import { bookTotals } from "@/lib/locationBook";
import {
  resetDb,
  createClassroom,
  createCard,
  createLesson,
  createLocation,
  createStudent,
  createStudentCard,
  jsonRequest,
  routeParams,
} from "../factories";

const { mockAuth } = vi.hoisted(() => ({ mockAuth: vi.fn() }));
vi.mock("@/lib/auth", () => ({ decodeAuthToken: mockAuth }));

import { GET, PUT } from "@/app/api/locations/[id]/book/route";

const at = (date: string) => new Date(`${date}T20:00:00+08:00`);

describe("/api/locations/:id/book", () => {
  let classroomId: number;
  let ownerId: number;
  let otherId: number;
  let tainan: number;
  let lessonId: number;
  let studentId: number;
  let cardId: number;

  const get = async (id = tainan) => {
    const res = await GET(new Request("http://test/api"), routeParams({ id: String(id) }));
    return { status: res.status, body: (await res.json()) as LocationBook };
  };
  const put = (body: unknown, id = tainan) => PUT(jsonRequest("PUT", body), routeParams({ id: String(id) }));
  const open = (lessonStarts = {}) => put({ ownerUserId: ownerId, startDate: "2026-11-10", lessonStarts });

  const addPeriod = (date: string, lesson = lessonId, taken = true) =>
    prisma.lessonPeriod.create({
      data: { lessonId: lesson, startTime: at(date), endTime: at(date), attendanceTakenAt: taken ? at(date) : null },
    });
  const attend = (lessonPeriodId: number, studentCardId: number | null, dropIn?: { amount: number; by: number | null; on: string }) =>
    prisma.attendanceRecord.create({
      data: {
        lessonPeriodId,
        studentId,
        studentCardId,
        ...(dropIn && {
          dropInCharge: {
            create: { amount: dropIn.amount, isPaid: dropIn.by !== null, paidByUserId: dropIn.by, paidAt: dropIn.by === null ? null : at(dropIn.on) },
          },
        }),
      },
    });
  const paidCard = async (by: number, on: string, options = {}) => {
    const card = await createStudentCard(studentId, cardId, { finalPrice: 2000, isPaid: true, ...options });
    return prisma.studentCard.update({ where: { id: card.id }, data: { paidByUserId: by, paidAt: at(on) } });
  };

  beforeEach(async () => {
    await resetDb();
    vi.useFakeTimers({ toFake: ["Date"], now: at("2026-12-21") });
    const classroom = await createClassroom();
    classroomId = classroom.id;
    ownerId = classroom.ownerId;
    const other = await prisma.user.create({ data: { name: "Sean", email: "sean@test.local", password: "!" } });
    otherId = other.id;
    await prisma.membership.create({ data: { userId: otherId, classroomId, role: "assistant" } });
    tainan = (await createLocation(classroomId, { name: "台南" })).id;
    lessonId = (await createLesson(classroomId, { name: "Bachata Lv2", locationId: tainan })).lesson.id;
    const teacher = await prisma.teacher.create({ data: { classroomId, name: "Charlene" } });
    await prisma.lesson.update({
      where: { id: lessonId },
      data: {
        revenueSplit: {
          steps: [
            { label: "場地費", teacherId: null, basis: "fixed", num: null, den: null, amount: 250 },
            { label: "Charlene", teacherId: teacher.id, basis: "remaining", num: 90, den: 100, amount: null },
          ],
          remainderLabel: "台南水庫",
        },
      },
    });
    studentId = (await createStudent(classroomId)).id;
    cardId = (await createCard(classroomId)).id;
    mockAuth.mockResolvedValue({ userId: ownerId, classroomId, role: "owner" });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("只有管理員能看、能設定；別間教室的分部 404", async () => {
    mockAuth.mockResolvedValue({ userId: otherId, classroomId, role: "assistant" });
    expect((await get()).status).toBe(403);
    expect((await open()).status).toBe(403);

    const stranger = await createClassroom({ email: "stranger@test.local" });
    mockAuth.mockResolvedValue({ userId: stranger.ownerId, classroomId: stranger.id, role: "owner" });
    expect((await get()).status).toBe(404);
    expect((await open()).status).toBe(404);
  });

  it("沒設定時 config 是 null；錢的人要是成員，別的分部的課不會存進去", async () => {
    expect((await get()).body.config).toBeNull();
    expect((await put({ ownerUserId: 999999, startDate: "2026-11-10" })).status).toBe(400);
    expect((await put({ ownerUserId: ownerId, startDate: "11/10" })).status).toBe(400);
    const { lesson: elsewhere } = await createLesson(classroomId, { name: "高雄課" });
    expect((await open({ [elsewhere.id]: "2027-01-10" })).status).toBe(200);
    expect((await get()).body.config).toEqual({ ownerUserId: ownerId, startDate: "2026-11-10", lessonStarts: {} });
  });

  it("收入只算這個人起算後收的；支出照分潤；結餘、還沒上完的課對得起來", async () => {
    await open();
    await paidCard(ownerId, "2026-11-09", { remainingSessions: 0 }); // 起算前
    await paidCard(otherId, "2026-11-20"); // 別人收、沒在台南用過
    const mine = await paidCard(ownerId, "2026-11-25", { remainingSessions: 3 });
    await createStudentCard(studentId, cardId, { finalPrice: 500, isPaid: true, origin: "CONVERSION" });

    const first = await addPeriod("2026-11-24");
    await attend(first.id, null, { amount: 1250, by: ownerId, on: "2026-11-24" });
    const second = await addPeriod("2026-12-01");
    await attend(second.id, null, { amount: 400, by: otherId, on: "2026-12-01" });
    await addPeriod("2026-12-08", lessonId, false); // 還沒點名

    const { body } = await get();
    expect(body.months).toEqual(["2026-11", "2026-12"]);
    expect(body.entries.map((e) => [e.date, e.kind, e.amount])).toEqual([
      ["2026-11-24", "dropIn", 1250],
      ["2026-11-24", "venue", -250],
      ["2026-11-24", "teacher", -900],
      ["2026-11-25", "card", 2000],
      ["2026-12-01", "venue", -250],
      ["2026-12-01", "teacher", -135],
    ]);
    expect(body.sessions.map((s) => [s.income, s.remainder?.amount])).toEqual([
      [1250, 100],
      [400, 15],
    ]);
    expect(body.cards.map((c) => [c.key, c.mine, c.value])).toEqual([[`card-${mine.id}`, true, 1000]]);
    expect(bookTotals(body.entries, body.cards)).toEqual({ income: 3250, expense: 1535, balance: 1715, owed: 1000, available: 715 });
  });

  it("用到別人收的卡：那堂標出來、列進課卡，但不算這個人的錢；轉換過的卡認當初收錢的人", async () => {
    await open();
    const original = await paidCard(otherId, "2026-10-05");
    const converted = await createStudentCard(studentId, cardId, { finalPrice: 1000, totalSessions: 5, remainingSessions: 4, isPaid: true, origin: "CONVERSION" });
    await prisma.studentCard.update({ where: { id: converted.id }, data: { paidByUserId: ownerId, paidAt: at("2026-11-20") } });
    await prisma.studentCard.update({ where: { id: original.id }, data: { convertedToId: converted.id, expiredAt: at("2026-11-20") } });
    const period = await addPeriod("2026-12-01");
    await attend(period.id, converted.id);

    const { body } = await get();
    expect(body.sessions[0].otherCards).toEqual([expect.objectContaining({ holder: "Sean", amount: 200 })]);
    expect(body.cards).toEqual([expect.objectContaining({ key: `card-${converted.id}`, mine: false, holder: "Sean" })]);
    expect(body.entries.some((e) => e.kind === "card")).toBe(false);
  });

  it("別人代收、後來交過來的卡：算交過來那天的收入", async () => {
    await open();
    const card = await paidCard(otherId, "2026-12-01");
    await prisma.studentCard.update({ where: { id: card.id }, data: { handedToUserId: ownerId, handedAt: at("2026-12-10") } });
    const { body } = await get();
    expect(body.entries).toEqual([expect.objectContaining({ kind: "card", date: "2026-12-10", amount: 2000 })]);
    expect(body.cards).toEqual([expect.objectContaining({ mine: true })]);
  });

  it("晚一點才算的課：那天以前的課和錢都不算；沒設分潤的課不猜", async () => {
    const { lesson: sunday } = await createLesson(classroomId, { name: "Salsa", locationId: tainan });
    await open({ [sunday.id]: "2026-12-20" });
    const before = await addPeriod("2026-12-13", sunday.id);
    await attend(before.id, null, { amount: 400, by: ownerId, on: "2026-12-13" });
    const after = await addPeriod("2026-12-20", sunday.id);
    await attend(after.id, null, { amount: 300, by: ownerId, on: "2026-12-20" });

    const { body } = await get();
    expect(body.entries.map((e) => e.amount)).toEqual([300]);
    expect(body.sessions).toEqual([expect.objectContaining({ periodId: after.id, income: 300, lines: null, remainder: null })]);
  });

  it("整期：收到的錢算收入，已點名的堂扣掉，剩下的是還沒上完的課", async () => {
    await open();
    await prisma.lesson.update({ where: { id: lessonId }, data: { termPrice: 1600, termSessions: 4 } });
    await prisma.lessonEnrollment.create({
      data: { lessonId, studentId, price: 1600, sessions: 4, isPaid: true, paidByUserId: ownerId, paidAt: at("2026-11-24") },
    });
    await addPeriod("2026-11-24");
    await addPeriod("2026-12-01");
    await addPeriod("2026-12-22", lessonId, false);
    await addPeriod("2026-12-29", lessonId, false);

    const { body } = await get();
    expect(body.entries.filter((e) => e.kind === "term").map((e) => e.amount)).toEqual([1600]);
    expect(body.sessions.map((s) => s.income)).toEqual([400, 400]);
    expect(body.cards).toEqual([expect.objectContaining({ mine: true, remaining: 2, total: 4, value: 800 })]);
  });
});
