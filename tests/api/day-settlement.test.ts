import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import prisma from "@/lib/prisma";
import { payees } from "@/lib/daySettlement";
import type { DaySettlement } from "@/store/slices/settlements";
import {
  resetDb,
  createClassroom,
  createCard,
  createLesson,
  createLocation,
  createMember,
  createStudent,
  createStudentCard,
  jsonRequest,
  routeParams,
} from "../factories";

const { mockAuth } = vi.hoisted(() => ({ mockAuth: vi.fn() }));
vi.mock("@/lib/auth", () => ({ decodeAuthToken: mockAuth }));

import { GET, POST, DELETE } from "@/app/api/locations/[id]/settlement/route";
import { GET as REMINDERS } from "@/app/api/settlements/route";
import { POST as receive, DELETE as undo } from "@/app/api/student-cards/handover/route";
import { GET as BOOK } from "@/app/api/locations/[id]/book/route";

const at = (date: string) => new Date(`${date}T20:00:00+08:00`);

describe("/api/locations/:id/settlement", () => {
  let classroomId: number;
  let ownerId: number;
  let seanId: number;
  let helperId: number;
  let tainan: number;
  let kaohsiung: number;
  let lessonId: number;
  let charlene: number;
  let mine: number;

  const as = (userId: number, role: string) => mockAuth.mockResolvedValue({ userId, classroomId, role });
  const get = async (date?: string) => {
    const res = await GET(new Request(`http://test/api${date ? `?date=${date}` : ""}`), routeParams({ id: String(tainan) }));
    return { status: res.status, body: (await res.json()) as DaySettlement };
  };
  const send = async (handler: typeof POST, method: string, body: unknown) => {
    const res = await handler(jsonRequest(method, body), routeParams({ id: String(tainan) }));
    return { status: res.status, body: await res.json() };
  };
  const seen = async (date: string) => {
    const slip = (await get(date)).body.slip!;
    const pays = payees(slip.pays, slip.adjustments).map(({ teacherId, amount }) => ({ teacherId, amount }));
    return { date, payTotal: slip.payTotal, pays };
  };
  const lock = async (date: string) => send(POST, "POST", await seen(date));
  const unlock = (date: string) => send(DELETE, "DELETE", { date });

  const addPeriod = (date: string, taken = true, lesson = lessonId) =>
    prisma.lessonPeriod.create({
      data: { lessonId: lesson, startTime: at(date), endTime: at(date), attendanceTakenAt: taken ? at(date) : null },
    });
  /** 一個人來上課付單堂。 */
  const dropIn = async (periodId: number, amount: number, by: number | null, date: string) => {
    const student = await createStudent(classroomId, { name: `S${amount}` });
    const record = await prisma.attendanceRecord.create({
      data: {
        lessonPeriodId: periodId,
        studentId: student.id,
        dropInCharge: { create: { amount, isPaid: by !== null, paidByUserId: by, paidAt: by === null ? null : at(date) } },
      },
      include: { dropInCharge: true },
    });
    return record.dropInCharge!;
  };

  beforeEach(async () => {
    await resetDb();
    vi.useFakeTimers({ toFake: ["Date"], now: at("2027-01-24") });
    const classroom = await createClassroom();
    classroomId = classroom.id;
    ownerId = classroom.ownerId;
    seanId = (await createMember(classroomId, { name: "Sean", email: "sean@test.local", role: "teacher" })).id;
    helperId = (await createMember(classroomId, { name: "Serena", email: "serena@test.local" })).id;
    tainan = (await createLocation(classroomId, { name: "台南" })).id;
    kaohsiung = (await createLocation(classroomId, { name: "高雄" })).id;
    lessonId = (await createLesson(classroomId, { name: "Bachata Lv2", locationId: tainan })).lesson.id;
    await prisma.location.update({
      where: { id: tainan },
      data: { book: { ownerUserId: ownerId, startDate: "2026-11-10", lessonStarts: { [lessonId]: "2027-01-10" } } },
    });
    await prisma.location.update({
      where: { id: kaohsiung },
      data: { book: { ownerUserId: seanId, startDate: "2026-12-01", lessonStarts: {} } },
    });
    charlene = (await prisma.teacher.create({ data: { classroomId, name: "Charlene" } })).id;
    mine = (await prisma.teacher.create({ data: { classroomId, name: "丁丁", userId: ownerId } })).id;
    await prisma.lesson.update({
      where: { id: lessonId },
      data: {
        revenueSplit: {
          steps: [
            { label: "場地費", teacherId: null, basis: "fixed", num: null, den: null, amount: 200 },
            { label: "舊名字", teacherId: charlene, basis: "total", num: 1, den: 4, amount: null },
            { label: "丁丁", teacherId: mine, basis: "total", num: 1, den: 4, amount: null },
          ],
          remainderLabel: "台南水庫",
        },
      },
    });
    as(ownerId, "owner");
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("起算後的上課日才有單；帳主自己的和場地費、水庫不算要付的；沒付錢的照算、只提醒", async () => {
    const before = await addPeriod("2027-01-03");
    await dropIn(before.id, 1000, ownerId, "2027-01-03");
    const period = await addPeriod("2027-01-10");
    await dropIn(period.id, 1000, ownerId, "2027-01-10");
    await dropIn(period.id, 600, null, "2027-01-10");

    const { slip, days, date } = (await get()).body;
    expect(days).toEqual([{ date: "2027-01-10", locked: false }]);
    expect(date).toBe("2027-01-10");
    expect(slip!.income).toBe(1600);
    expect(slip!.payTotal).toBe(400);
    expect(slip!.pays.map((p) => [p.name, p.amount, p.isKeeper])).toEqual([
      ["Charlene", 400, false],
      ["丁丁", 400, true],
    ]);
    expect(slip!.kept).toEqual([
      { label: "場地費", amount: 200 },
      { label: "台南水庫", amount: 600 },
    ]);
    expect(slip!.sessions[0]).toMatchObject({ unpaid: ["S600"], byKind: { dropIn: 1600, card: 0, term: 0 }, attendeeCount: 2 });
  });

  it("每堂列出誰來、怎麼付、算多少，加起來就是收入；鎖住後照樣看得到", async () => {
    const period = await addPeriod("2027-01-10");
    await dropIn(period.id, 600, null, "2027-01-10");
    const cardStudent = await createStudent(classroomId, { name: "用卡" });
    const card = await createCard(classroomId, { name: "4 堂課卡" });
    const bought = await createStudentCard(cardStudent.id, card.id, { finalPrice: 1600, totalSessions: 4, isPaid: true });
    await prisma.attendanceRecord.create({
      data: { lessonPeriodId: period.id, studentId: cardStudent.id, studentCardId: bought.id, sessionsUsed: 2 },
    });
    const noCard = await createStudent(classroomId, { name: "沒卡" });
    await prisma.attendanceRecord.create({ data: { lessonPeriodId: period.id, studentId: noCard.id } });
    await prisma.lesson.update({ where: { id: lessonId }, data: { termPrice: 1500, termSessions: 5 } });
    for (const name of ["請假生", "曠課生"]) {
      const student = await createStudent(classroomId, { name });
      const enrollment = await prisma.lessonEnrollment.create({
        data: { lessonId, studentId: student.id, price: 1500, sessions: 5, isPaid: true, paidByUserId: ownerId, paidAt: at("2027-01-10") },
      });
      if (name === "請假生") await prisma.periodLeave.create({ data: { lessonPeriodId: period.id, enrollmentId: enrollment.id } });
    }

    const rows = async () => {
      const [session] = (await get("2027-01-10")).body.slip!.sessions;
      expect(session.students.reduce((sum, s) => sum + (s.amount ?? 0), 0)).toBe(session.income);
      return session.students.map((s) => [s.name, s.how, s.amount, s.unpaid]);
    };
    const expected = [
      ["S600", "單堂", 600, true],
      ["用卡", "4 堂課卡 −2", 800, false],
      ["沒卡", "還沒扣卡", null, false],
      ["請假生", "整期 · 請假", 300, false],
      ["曠課生", "整期 · 曠課", 300, false],
    ];
    expect(await rows()).toEqual(expected);
    expect((await lock("2027-01-10")).status).toBe(200);
    expect(await rows()).toEqual(expected);
  });

  it("鎖住後補點名不動這張，差額只在下一張補一次；補過之後前一張不能解鎖", async () => {
    const first = await addPeriod("2027-01-10");
    await dropIn(first.id, 1000, ownerId, "2027-01-10");
    expect((await lock("2027-01-10")).status).toBe(200);

    await dropIn(first.id, 400, ownerId, "2027-01-11");
    const second = await addPeriod("2027-01-17");
    await dropIn(second.id, 800, ownerId, "2027-01-17");
    const third = await addPeriod("2027-01-24");
    await dropIn(third.id, 800, ownerId, "2027-01-24");

    const locked = (await get("2027-01-10")).body.slip!;
    expect(locked.payTotal).toBe(250);
    expect(locked.lockedBy).toBe("Owner");
    expect(locked.changes).toEqual([{ date: "2027-01-10", teacherId: charlene, name: "Charlene", amount: 100 }]);

    const next = (await get("2027-01-17")).body;
    expect(next.slip!.adjustments).toHaveLength(1);
    expect(next.slip!.payTotal).toBe(300);
    expect(next.overdue).toEqual(["2027-01-17", "2027-01-24"]);

    expect((await lock("2027-01-17")).status).toBe(200);
    expect((await get("2027-01-10")).body.slip!.changes).toEqual([]);
    expect((await get("2027-01-24")).body.slip!.adjustments).toEqual([]);

    // 又取消了一個人：多付的從下一張扣回來。
    await prisma.attendanceRecord.deleteMany({ where: { lessonPeriodId: first.id, dropInCharge: { amount: 1000 } } });
    expect((await get("2027-01-24")).body.slip!.adjustments).toEqual([
      { date: "2027-01-10", teacherId: charlene, name: "Charlene", amount: -250 },
    ]);

    expect(await unlock("2027-01-10")).toMatchObject({ status: 409 });
    expect((await unlock("2027-01-17")).status).toBe(200);
    expect((await unlock("2027-01-10")).status).toBe(200);
    expect(await prisma.daySettlement.count()).toBe(0);
  });

  it("看到的金額跟現在不一樣、已經鎖過、還沒點名：都不能鎖", async () => {
    const period = await addPeriod("2027-01-10");
    await dropIn(period.id, 1000, ownerId, "2027-01-10");
    await addPeriod("2027-01-17", false);
    expect((await send(POST, "POST", { ...(await seen("2027-01-10")), payTotal: 1 })).status).toBe(409);
    expect((await send(POST, "POST", { date: "2027-01-17", payTotal: 0, pays: [] })).status).toBe(400);
    // 總額一樣、分到的人不一樣也不能鎖。
    expect((await send(POST, "POST", { date: "2027-01-10", payTotal: 250, pays: [{ teacherId: mine, amount: 250 }] })).status).toBe(409);
    const same = await seen("2027-01-10");
    expect((await send(POST, "POST", same)).status).toBe(200);
    expect((await send(POST, "POST", same)).status).toBe(409);
  });

  it("只有管理員和帳主能看；別的帳主、小幫手 403，別間教室 404", async () => {
    as(seanId, "teacher");
    expect((await get()).status).toBe(403);
    as(helperId, "assistant");
    expect((await get()).status).toBe(403);
    expect(await (await REMINDERS(new Request("http://test/api"), routeParams({}))).json()).toEqual([]);
    const stranger = await createClassroom({ email: "stranger@test.local" });
    mockAuth.mockResolvedValue({ userId: stranger.ownerId, classroomId: stranger.id, role: "owner" });
    expect((await get()).status).toBe(404);
  });

  it("今天頁的提醒：鎖過第一張之後才催前面沒鎖的", async () => {
    const reminders = async () =>
      (await (await REMINDERS(new Request("http://test/api"), routeParams({}))).json()).find(
        (r: { locationId: number }) => r.locationId === tainan
      );
    const period = await addPeriod("2027-01-10");
    await dropIn(period.id, 1000, ownerId, "2027-01-10");
    await addPeriod("2027-01-17");
    await addPeriod("2027-01-24", false);
    expect(await reminders()).toMatchObject({ isKeeper: true, inUse: false, overdue: [], today: "2027-01-24" });
    await lock("2027-01-10");
    expect(await reminders()).toMatchObject({ inUse: true, overdue: ["2027-01-17"] });
  });

  it("單堂、整期的代收：列出來、收到、進帳主的帳、改回來；高雄的帳主不能收台南的", async () => {
    const period = await addPeriod("2027-01-10");
    const charge = await dropIn(period.id, 500, helperId, "2027-01-10");
    await dropIn(period.id, 700, ownerId, "2027-01-10");
    // 別的帳主收的單堂也要交過來：課在台南。
    const bySean = await dropIn(period.id, 900, seanId, "2027-01-10");
    const student = await createStudent(classroomId, { name: "整期生" });
    const enrollment = await prisma.lessonEnrollment.create({
      data: { lessonId, studentId: student.id, price: 1600, sessions: 5, isPaid: true, paidByUserId: helperId, paidAt: at("2027-01-10") },
    });

    const listed = (await get("2027-01-10")).body.handovers;
    expect(listed.map((h) => [h.kind, h.amount, h.collector, h.receivedOn])).toEqual([
      ["dropIn", 500, "Serena", null],
      ["enrollment", 1600, "Serena", null],
      ["dropIn", 900, "Sean", null],
    ].sort((a, b) => listed.findIndex((h) => h.amount === a[1]) - listed.findIndex((h) => h.amount === b[1])));

    const ids = { dropInIds: [charge.id, bySean.id], enrollmentIds: [enrollment.id] };
    expect((await receive(jsonRequest("POST", { ...ids, toUserId: seanId }), routeParams({}))).status).toBe(400);
    expect((await receive(jsonRequest("POST", { ...ids, toUserId: ownerId }), routeParams({}))).status).toBe(200);
    expect((await receive(jsonRequest("POST", { ...ids, toUserId: ownerId }), routeParams({}))).status).toBe(400);
    expect((await get("2027-01-10")).body.handovers.every((h) => h.receivedOn === "2027-01-24")).toBe(true);

    const book = async () => (await BOOK(new Request("http://test/api"), routeParams({ id: String(tainan) }))).json();
    const income = (b: { entries: { amount: number }[] }) => b.entries.filter((e) => e.amount > 0).map((e) => e.amount).sort((a, b) => a - b);
    expect(income(await book())).toEqual([500, 700, 900, 1600]);

    expect((await undo(jsonRequest("DELETE", ids), routeParams({}))).status).toBe(200);
    expect(income(await book())).toEqual([700]);
    expect((await undo(jsonRequest("DELETE", {}), routeParams({}))).status).toBe(400);
  });

  it("高雄帳主收的卡在台南用：另外標出來，明確說算這裡的才收得過來", async () => {
    const period = await addPeriod("2027-01-10");
    const student = await createStudent(classroomId, { name: "Yoyo" });
    const card = await createStudentCard(student.id, (await createCard(classroomId)).id, { finalPrice: 2400, isPaid: true });
    await prisma.studentCard.update({ where: { id: card.id }, data: { paidByUserId: seanId, paidAt: at("2027-01-10") } });
    await prisma.attendanceRecord.create({ data: { lessonPeriodId: period.id, studentId: student.id, studentCardId: card.id } });

    expect((await get()).body.handovers).toMatchObject([{ kind: "card", otherKeeper: true, collector: "Sean" }]);
    const body = { studentCardIds: [card.id], toUserId: ownerId };
    expect((await receive(jsonRequest("POST", body), routeParams({}))).status).toBe(400);
    expect((await receive(jsonRequest("POST", { ...body, fromOtherKeeper: true }), routeParams({}))).status).toBe(200);
  });

  it("高雄帳主收的卡沒在台南用過：說算這裡的也收不過來", async () => {
    const student = await createStudent(classroomId, { name: "Yoyo" });
    const card = await createStudentCard(student.id, (await createCard(classroomId)).id, { finalPrice: 2400, isPaid: true });
    await prisma.studentCard.update({ where: { id: card.id }, data: { paidByUserId: seanId, paidAt: at("2027-01-10") } });
    const body = { studentCardIds: [card.id], toUserId: ownerId, fromOtherKeeper: true };
    expect((await receive(jsonRequest("POST", body), routeParams({}))).status).toBe(400);
  });

  it("鎖住之後換帳主、把起算日改晚：付過的那天不會冒出差額", async () => {
    const period = await addPeriod("2027-01-10");
    await dropIn(period.id, 1000, ownerId, "2027-01-10");
    expect((await lock("2027-01-10")).status).toBe(200);
    await prisma.teacher.create({ data: { classroomId, name: "Sean", userId: seanId } });
    await prisma.location.update({
      where: { id: tainan },
      data: { book: { ownerUserId: seanId, startDate: "2027-01-15", lessonStarts: { [lessonId]: "2027-01-15" } } },
    });
    expect((await get("2027-01-10")).body.slip!.changes).toEqual([]);
  });
});
