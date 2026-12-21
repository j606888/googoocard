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

  it("does not leak another classroom and rejects a bad month", async () => {
    await addPeriod(lessonId, "2026-12-15");
    const other = await createClassroom({ email: "other@test.local" });
    mockAuth.mockResolvedValue({ userId: other.ownerId, classroomId: other.id, role: "owner" });
    const { body } = await get();
    expect([body.lessons, body.cards, body.keepers]).toEqual([[], [], []]);
    expect((await get("2026-13")).status).toBe(400);
  });
});
