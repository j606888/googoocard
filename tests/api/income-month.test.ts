import { describe, it, expect, beforeEach, vi } from "vitest";
import prisma from "@/lib/prisma";
import type { IncomeMonth } from "@/service/incomeMonth";
import {
  resetDb,
  createClassroom,
  createCard,
  createLesson,
  createLocation,
  createStudent,
  createStudentCard,
  routeParams,
} from "../factories";

const { mockAuth } = vi.hoisted(() => ({ mockAuth: vi.fn() }));
vi.mock("@/lib/auth", () => ({ decodeAuthToken: mockAuth }));

import { GET } from "@/app/api/income/month/[month]/route";
import { POST as receive, DELETE as undo } from "@/app/api/student-cards/handover/route";
import { GET as getSessionMonth } from "@/app/api/income/session-monthly/[month]/route";

const at = (date: string) => new Date(`${date}T20:00:00+08:00`);

describe("GET /api/income/month/:month", () => {
  let classroomId: number;
  let ownerId: number;
  let seanId: number;
  let helperId: number;
  let tainan: number;
  let kaohsiung: number;
  let lessonId: number;
  let cardId: number;

  const get = async (month = "2026-12") => {
    const res = await GET(new Request("http://test/api"), routeParams({ month }));
    return { status: res.status, body: (await res.json()) as IncomeMonth };
  };
  const user = async (name: string) => {
    const u = await prisma.user.create({ data: { name, email: `${name}@test.local`, password: "!" } });
    await prisma.membership.create({ data: { userId: u.id, classroomId, role: "teacher" } });
    return u.id;
  };
  const student = async (name: string) => (await createStudent(classroomId, { name })).id;
  const buy = async (studentId: number, by: number | null, options = {}) => {
    const card = await createStudentCard(studentId, cardId, { finalPrice: 2400, isPaid: by !== null, createdAt: at("2026-12-01"), ...options });
    return prisma.studentCard.update({ where: { id: card.id }, data: { paidByUserId: by, paidAt: by ? at("2026-12-01") : null } });
  };
  const addPeriod = (lesson: number, date: string, taken = true) =>
    prisma.lessonPeriod.create({
      data: { lessonId: lesson, startTime: at(date), endTime: at(date), attendanceTakenAt: taken ? at(date) : null },
    });
  const attend = (lessonPeriodId: number, studentId: number, studentCardId: number | null = null) =>
    prisma.attendanceRecord.create({ data: { lessonPeriodId, studentId, studentCardId } });

  beforeEach(async () => {
    await resetDb();
    const classroom = await createClassroom();
    classroomId = classroom.id;
    ownerId = classroom.ownerId;
    mockAuth.mockResolvedValue({ userId: ownerId, classroomId, role: "owner" });
    seanId = await user("Sean");
    helperId = await user("Serena");
    tainan = (await createLocation(classroomId, { name: "台南" })).id;
    kaohsiung = (await createLocation(classroomId, { name: "高雄" })).id;
    await prisma.location.update({ where: { id: tainan }, data: { book: { ownerUserId: ownerId, startDate: "2026-11-01", lessonStarts: {} } } });
    lessonId = (await createLesson(classroomId, { name: "Bachata", locationId: tainan })).lesson.id;
    cardId = (await createCard(classroomId)).id;
  });

  const keepKaohsiung = () =>
    prisma.location.update({ where: { id: kaohsiung }, data: { book: { ownerUserId: seanId, startDate: "2026-11-01", lessonStarts: {} } } });

  it("flags students whose money someone else holds, and splits the revenue", async () => {
    const teacher = await prisma.teacher.create({ data: { classroomId, name: "Charlene" } });
    await prisma.lesson.update({
      where: { id: lessonId },
      data: {
        revenueSplit: {
          steps: [{ label: "Charlene", teacherId: teacher.id, basis: "total", num: 1, den: 2, amount: null }],
          remainderLabel: "台南水庫",
        },
      },
    });
    const period = await addPeriod(lessonId, "2026-12-15");
    const mine = await student("小龍");
    const other = await student("Yoyo");
    const unpaid = await student("家伃");
    await attend(period.id, mine, (await buy(mine, ownerId)).id);
    await attend(period.id, other, (await buy(other, seanId)).id);
    await attend(period.id, unpaid, (await buy(unpaid, null)).id);

    const [lesson] = (await get()).body.lessons;
    expect(lesson.revenue).toBe(1200);
    expect(lesson.students.map((s) => [s.name, s.amount, s.flag])).toEqual([
      ["小龍", 400, null],
      ["Yoyo", 400, "Sean 收"],
      ["家伃", 400, "還沒付款"],
    ]);
    expect(lesson.split?.lines[0].amount).toBe(600);
  });

  it("looks through a transferred card to whoever took the money", async () => {
    const from = await student("A");
    const to = await student("B");
    const original = await buy(from, seanId);
    const moved = await buy(to, null, { origin: "TRANSFER", isPaid: true });
    await prisma.studentCard.update({ where: { id: original.id }, data: { transferredToId: moved.id } });
    const period = await addPeriod(lessonId, "2026-12-15");
    await attend(period.id, to, moved.id);
    expect((await get()).body.lessons[0].students[0].flag).toBe("Sean 收");
  });

  it("counts absent term students, and gives way to a card — same total as the old endpoint", async () => {
    await prisma.lesson.update({ where: { id: lessonId }, data: { termPrice: 1600, termSessions: 5 } });
    const [came, absent, byCard] = [await student("來"), await student("沒來"), await student("用卡")];
    for (const studentId of [came, absent, byCard]) {
      await prisma.lessonEnrollment.create({ data: { lessonId, studentId, price: 1600, sessions: 5, isPaid: true, paidByUserId: ownerId } });
    }
    const period = await addPeriod(lessonId, "2026-12-15");
    await attend(period.id, came);
    await attend(period.id, byCard, (await buy(byCard, ownerId)).id);

    const { lessons } = (await get()).body;
    expect(lessons[0].students.map((s) => [s.name, s.kind, s.amount, s.present])).toEqual([
      ["來", "term", 320, true],
      ["用卡", "card", 400, true],
      ["沒來", "term", 320, false],
    ]);
    const old = await (await getSessionMonth(new Request("http://test/api"), routeParams({ month: "2026-12" }))).json();
    expect(lessons[0].revenue).toBe(old.totalRevenue);
  });

  it("lists periods not taken yet without any revenue", async () => {
    const period = await addPeriod(lessonId, "2026-12-29", false);
    const s = await student("自助");
    await attend(period.id, s, (await buy(s, ownerId)).id);
    expect((await get()).body.lessons).toMatchObject([{ taken: false, revenue: 0, students: [] }]);
  });

  it("gives a keeper's cards to their location and marks the rest as held on behalf", async () => {
    await keepKaohsiung();
    const south = (await createLesson(classroomId, { name: "Salsa", locationId: kaohsiung })).lesson.id;
    const period = await addPeriod(south, "2026-12-03");
    const [a, b, c, d] = [await student("丁收"), await student("尚收"), await student("代收"), await student("新人")];
    // 丁丁收的算台南，就算這張卡在高雄用。
    await attend(period.id, a, (await buy(a, ownerId)).id);
    await buy(b, seanId);
    await attend(period.id, c, (await buy(c, helperId)).id);
    await buy(d, helperId);

    const cards = (await get()).body.cards;
    const of = (name: string) => cards.find((x) => x.studentName === name)!;
    expect([of("丁收").location?.name, of("丁收").onBehalf]).toEqual(["台南", false]);
    expect([of("尚收").location?.name, of("尚收").onBehalf]).toEqual(["高雄", false]);
    expect([of("代收").location?.name, of("代收").onBehalf, of("代收").receiver]).toEqual(["高雄", true, "Serena"]);
    expect([of("新人").location, of("新人").onBehalf]).toEqual([null, true]);
  });

  describe("代收轉交", () => {
    const hand = async (method: "POST" | "DELETE", body: object) => {
      const res = await (method === "POST" ? receive : undo)(
        new Request("http://test/api", { method, body: JSON.stringify(body) }),
        routeParams({})
      );
      return { status: res.status, code: ((await res.json()) as { code?: string }).code };
    };
    const login = (userId: number, role: string) => mockAuth.mockResolvedValue({ userId, classroomId, role });
    let held: number;
    beforeEach(async () => {
      await keepKaohsiung();
      const lesson = (await createLesson(classroomId, { name: "Salsa", locationId: kaohsiung })).lesson.id;
      const s = await student("代收");
      held = (await buy(s, helperId)).id;
      await attend((await addPeriod(lesson, "2026-12-03")).id, s, held);
    });
    const only = async () => {
      const { cards, lessons } = (await get()).body;
      const c = cards.find((x) => x.id === held)!;
      return [c.location?.name, c.onBehalf, c.receiver, c.handedTo?.name ?? null, lessons[0].students[0].flag];
    };

    it("收到後算管錢的人的，還看得到當初誰收；可以改回來", async () => {
      expect(await only()).toEqual(["高雄", true, "Serena", null, "Serena 收"]);
      login(seanId, "assistant");
      expect((await get()).body.canReceiveFor).toEqual([seanId]);
      expect((await hand("POST", { studentCardIds: [held], toUserId: seanId })).status).toBe(200);
      expect(await only()).toEqual(["高雄", false, "Serena", "Sean", null]);
      expect(await prisma.event.count({ where: { title: "代收轉交", resourceId: held } })).toBe(1);
      expect(await hand("POST", { studentCardIds: [held], toUserId: seanId })).toEqual({ status: 400, code: "NOT_ON_BEHALF" });

      expect((await hand("DELETE", { studentCardIds: [held] })).status).toBe(200);
      expect((await only())[1]).toBe(true);
    });

    it("只有管理員和管錢的人自己能按；只能交給管錢的人", async () => {
      login(helperId, "assistant");
      expect((await get()).body.canReceiveFor).toEqual([]);
      expect((await hand("POST", { studentCardIds: [held], toUserId: seanId })).status).toBe(403);
      login(seanId, "assistant");
      expect((await hand("POST", { studentCardIds: [held], toUserId: ownerId })).status).toBe(403);
      login(ownerId, "owner");
      expect((await hand("POST", { studentCardIds: [held], toUserId: helperId })).code).toBe("INVALID_RECEIVER");
      expect((await hand("POST", { studentCardIds: [held], toUserId: seanId })).status).toBe(200);
      login(helperId, "assistant");
      expect((await hand("DELETE", { studentCardIds: [held] })).status).toBe(403);
    });

    it("還沒付款、管錢的人自己收的、別間教室的都不能按，整批不寫", async () => {
      const s = await student("其他");
      for (const id of [(await buy(s, null)).id, (await buy(s, seanId)).id]) {
        expect((await hand("POST", { studentCardIds: [held, id], toUserId: seanId })).code).toBe("NOT_ON_BEHALF");
      }
      const other = await createClassroom({ email: "other@test.local" });
      const theirs = await createStudentCard((await createStudent(other.id)).id, (await createCard(other.id)).id);
      expect((await hand("POST", { studentCardIds: [held, theirs.id], toUserId: seanId })).status).toBe(404);
      expect((await only())[1]).toBe(true);
    });
  });

  it("does not leak another classroom and rejects a bad month", async () => {
    await addPeriod(lessonId, "2026-12-15");
    const other = await createClassroom({ email: "other@test.local" });
    mockAuth.mockResolvedValue({ userId: other.ownerId, classroomId: other.id, role: "owner" });
    const { body } = await get();
    expect([body.lessons, body.cards, body.keepers]).toEqual([[], [], []]);
    expect((await get("2026-13")).status).toBe(400);
  });
});
