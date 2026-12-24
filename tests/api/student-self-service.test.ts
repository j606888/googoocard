import { beforeEach, describe, expect, it, vi } from "vitest";
import prisma from "@/lib/prisma";
import { createClassroom, createLesson, createLessonGroup, createStudent, jsonRequest, resetDb, routeParams } from "../factories";

const auth = vi.hoisted(() => ({ userId: 0, classroomId: 0 }));
vi.mock("@/lib/auth", () => ({ decodeAuthToken: async () => auth }));
// token 就是 lineUserId。
vi.mock("@/lib/line", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/line")>()),
  verifyIdToken: async (token: string) => (token ? { userId: token } : null),
}));
vi.mock("@/service/push", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/service/push")>()),
  notifyClassroom: vi.fn(async () => {}),
}));

import { POST as postPlan } from "@/app/api/liff/plan/route";
import { POST as postSelfEnroll } from "@/app/api/liff/enroll/route";
import { GET as getSchedule } from "@/app/api/liff/schedule/route";
import { POST as postRenew } from "@/app/api/lessons/[id]/enrollments/renew/route";
import { GET as getRoster, POST as postEnrollment } from "@/app/api/lessons/[id]/enrollments/route";
import { countTodos, getTodos } from "@/service/todos";
import { toTaipeiMonthKey } from "@/lib/taipei-date";

const DAY = 24 * 60 * 60 * 1000;
const liff = (token: string, body: unknown) =>
  new Request("http://test.local/api/liff", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });

describe("學生自己在課表上做的事", () => {
  let classroomId: number;
  let lessonId: number;
  let studentId: number;
  let past: number;
  let future: number;

  const addPeriod = async (lesson: number, offset: number) => {
    const startTime = new Date(Date.now() + offset);
    return prisma.lessonPeriod.create({
      data: { lessonId: lesson, startTime, endTime: new Date(startTime.getTime() + 60 * 60 * 1000) },
    });
  };
  const plan = async (periodId: number, coming: boolean, token = "Ume") =>
    postPlan(liff(token, { studentId, periodId, coming }), routeParams({}));

  beforeEach(async () => {
    await resetDb();
    const classroom = await createClassroom();
    classroomId = auth.classroomId = classroom.id;
    auth.userId = classroom.ownerId;
    lessonId = (await createLesson(classroomId)).lesson.id;
    studentId = (await createStudent(classroomId, { name: "小美" })).id;
    await prisma.student.update({ where: { id: studentId }, data: { lineUserId: "Ume" } });
    past = (await addPeriod(lessonId, -60 * 1000)).id;
    future = (await addPeriod(lessonId, 60 * 60 * 1000)).id;
  });

  it("還沒開課的整期不進紅色數字，第一堂那天才算", async () => {
    const next = (await createLesson(classroomId)).lesson.id;
    const first = await addPeriod(next, 3 * DAY);
    await prisma.lessonEnrollment.create({ data: { lessonId: next, studentId, price: 1600, sessions: 5 } });
    const early = await getTodos(classroomId);
    expect(early.urgentCount).toBe(0);
    expect(await countTodos(classroomId)).toBe(0);
    expect(early.upcomingEnrollments).toHaveLength(1);

    await prisma.lessonPeriod.update({ where: { id: first.id }, data: { startTime: new Date() } });
    const due = await getTodos(classroomId);
    expect(due.unpaidEnrollments).toHaveLength(1);
    expect(due.upcomingEnrollments).toEqual([]);
    expect(await countTodos(classroomId)).toBe(1);
  });

  it("「我會去」記成預計會來，再按一次取消；重複按不會多一筆", async () => {
    expect(await (await plan(future, true)).json()).toEqual({ plan: "booked" });
    await plan(future, true);
    const rows = await prisma.periodBooking.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ studentId, lessonPeriodId: future, source: "STUDENT" });
    expect(await (await plan(future, false)).json()).toEqual({ plan: "none" });
    expect(await prisma.periodBooking.count()).toBe(0);
  });

  it("開始了、點過名、課結束了的堂不能改；別人的身分、別間教室的堂也不行", async () => {
    expect((await plan(past, true)).status).toBe(400);
    await prisma.lessonPeriod.update({ where: { id: future }, data: { attendanceTakenAt: new Date() } });
    expect((await plan(future, true)).status).toBe(400);
    await prisma.lessonPeriod.update({ where: { id: future }, data: { attendanceTakenAt: null } });
    await prisma.lesson.update({ where: { id: lessonId }, data: { endedAt: new Date() } });
    expect((await plan(future, true)).status).toBe(400);
    expect((await plan(future, true, "Uother")).status).toBe(403);

    const other = await createClassroom({ name: "B", email: "b@test.local" });
    const elsewhere = await addPeriod((await createLesson(other.id)).lesson.id, DAY);
    expect((await plan(elsewhere.id, true)).status).toBe(404);
    expect(await prisma.periodBooking.count()).toBe(0);
  });

  it("報整期的人改的是請假，不是預計會來", async () => {
    await prisma.lesson.update({ where: { id: lessonId }, data: { termPrice: 1600, termSessions: 5 } });
    await postEnrollment(jsonRequest("POST", { studentId, isPaid: false }), routeParams({ id: String(lessonId) }));
    expect(await (await plan(future, false)).json()).toEqual({ plan: "leave" });
    expect(await prisma.periodLeave.findMany()).toMatchObject([{ lessonPeriodId: future, source: "STUDENT" }]);
    expect(await (await plan(future, true)).json()).toEqual({ plan: "term" });
    expect(await prisma.periodLeave.count()).toBe(0);
    expect(await prisma.periodBooking.count()).toBe(0);
  });

  it("課表帶出每一堂的狀態；過去的堂是 null，沒綁定的訪客看不到", async () => {
    await plan(future, true);
    const month = toTaipeiMonthKey(new Date(Date.now() + 60 * 60 * 1000));
    const res = await getSchedule(
      new Request(`http://test.local/api/liff/schedule?studentId=${studentId}&month=${month}`, {
        headers: { Authorization: "Bearer Ume" },
      })
    );
    const body = await res.json();
    expect(body.periods.find((p: { id: number }) => p.id === future).plan).toBe("booked");
    expect(body.periods.find((p: { id: number }) => p.id === past)?.plan ?? null).toBeNull();
  });

  describe("自己報整期", () => {
    let term: number;
    const enroll = () => postSelfEnroll(liff("Ume", { studentId, lessonId: term }), routeParams({}));

    beforeEach(async () => {
      term = (await createLesson(classroomId, { name: "新一期" })).lesson.id;
      await prisma.lesson.update({ where: { id: term }, data: { termPrice: 1600, termSessions: 5 } });
      await addPeriod(term, DAY);
    });

    it("老師沒開放就不能報；開放後照定價、未付款，而且只能報一次", async () => {
      expect((await enroll()).status).toBe(400);
      await prisma.lesson.update({ where: { id: term }, data: { termSelfEnroll: true } });
      expect((await enroll()).status).toBe(200);
      expect(await prisma.lessonEnrollment.findMany()).toMatchObject([
        { studentId, price: 1600, sessions: 5, isPaid: false, source: "STUDENT" },
      ]);
      expect((await enroll()).status).toBe(400);
      expect(await prisma.lessonEnrollment.count()).toBe(1);
    });

    it("上一期半價的人，自己報也是半價", async () => {
      const group = await createLessonGroup(classroomId);
      await prisma.lesson.update({ where: { id: term }, data: { termSelfEnroll: true, groupId: group.id } });
      const before = (await createLesson(classroomId)).lesson.id;
      await prisma.lesson.update({ where: { id: before }, data: { termPrice: 1600, termSessions: 5, groupId: group.id } });
      await addPeriod(before, -30 * DAY);
      await prisma.lessonEnrollment.create({ data: { lessonId: before, studentId, price: 800, sessions: 5, isPaid: true } });
      expect((await enroll()).status).toBe(200);
      expect(await prisma.lessonEnrollment.findFirstOrThrow({ where: { lessonId: term } })).toMatchObject({ price: 800 });
    });

    it("第一堂開始了就不收，還沒點名也一樣", async () => {
      await prisma.lesson.update({ where: { id: term }, data: { termSelfEnroll: true } });
      await addPeriod(term, -60 * 60 * 1000);
      expect((await enroll()).status).toBe(400);
    });

    it("第一堂點過名就不收了（沒有插班）", async () => {
      await prisma.lesson.update({ where: { id: term }, data: { termSelfEnroll: true } });
      await prisma.lessonPeriod.updateMany({ where: { lessonId: term }, data: { attendanceTakenAt: new Date() } });
      expect((await enroll()).status).toBe(400);
    });
  });

  it("一鍵續報：列出上一期的人、保留個別價，登記後是未付款；報過的不重複", async () => {
    const group = await createLessonGroup(classroomId);
    const old = (await createLesson(classroomId, { name: "第 1 期", groupId: group.id })).lesson.id;
    const next = (await createLesson(classroomId, { name: "第 2 期", groupId: group.id })).lesson.id;
    await prisma.lesson.updateMany({ where: { id: { in: [old, next] } }, data: { termPrice: 1600, termSessions: 5 } });
    await addPeriod(old, -30 * DAY);
    await addPeriod(next, DAY);
    const second = await createStudent(classroomId, { name: "阿丁" });
    const oldParams = () => routeParams({ id: String(old) });
    await postEnrollment(jsonRequest("POST", { studentId, price: 800, isPaid: true }), oldParams());
    await postEnrollment(jsonRequest("POST", { studentId: second.id, isPaid: true }), oldParams());

    const nextParams = () => routeParams({ id: String(next) });
    const roster = await (await getRoster(jsonRequest("GET"), nextParams())).json();
    expect(roster.renewable.map((r: { student: { name: string }; price: number }) => [r.student.name, r.price])).toEqual([
      ["小美", 800],
      ["阿丁", 1600],
    ]);

    const renew = (ids: number[]) => postRenew(jsonRequest("POST", { studentIds: ids }), nextParams());
    expect(await (await renew([studentId])).json()).toEqual({ count: 1 });
    expect(await (await renew([studentId, second.id])).json()).toEqual({ count: 1 });
    const rows = await prisma.lessonEnrollment.findMany({ where: { lessonId: next }, orderBy: { id: "asc" } });
    expect(rows.map((r) => [r.studentId, r.price, r.isPaid])).toEqual([
      [studentId, 800, false],
      [second.id, 1600, false],
    ]);
  });
});
