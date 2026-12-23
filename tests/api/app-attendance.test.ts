import { describe, it, expect, beforeEach, vi } from "vitest";
import prisma from "@/lib/prisma";
import {
  resetDb,
  createClassroom,
  createStudent,
  createCard,
  createLesson,
  createStudentCard,
  createPendingAttendance,
  routeParams,
} from "../factories";

const auth = vi.hoisted(() => ({ userId: 1, classroomId: 0, role: "owner" }));
vi.mock("@/lib/auth", () => ({ decodeAuthToken: async () => auth }));

import { GET } from "@/app/api/lessons/[id]/periods/[periodId]/app-attendance/route";
import { takeAttendance } from "@/domains/attendance/attendance.service";
import type { AppAttendanceRow } from "@/service/appAttendance";

async function load(lessonId: number, periodId: number) {
  const res = await GET(
    new Request("http://test.local/x"),
    routeParams({ id: String(lessonId), periodId: String(periodId) })
  );
  return {
    status: res.status,
    body: (await res.json()) as { mode: "native" | "web"; rows: AppAttendanceRow[]; recordStudentIds: number[] },
  };
}

describe("GET app-attendance — App 原生點名頁的整包資料", () => {
  let classroomId: number;

  beforeEach(async () => {
    await resetDb();
    const classroom = await createClassroom();
    classroomId = classroom.id;
    auth.classroomId = classroomId;
    auth.userId = classroom.ownerId;
  });

  it("分組、卡況文字、多張卡預設扣剩最少的那張", async () => {
    const card = await createCard(classroomId, { name: "8 堂卡", sessions: 8 });
    const { lesson, period } = await createLesson(classroomId, { cardIds: [card.id], withPeriod: true });
    const oneCard = await createStudent(classroomId, { name: "A 一張卡" });
    const twoCards = await createStudent(classroomId, { name: "B 兩張卡" });
    const noCard = await createStudent(classroomId, { name: "C 沒卡" });
    const outsider = await createStudent(classroomId, { name: "D 名冊外" });
    const arrived = await createStudent(classroomId, { name: "E 已簽到" });
    await prisma.lessonStudent.createMany({
      data: [oneCard, twoCards, noCard].map((s) => ({ lessonId: lesson.id, studentId: s.id })),
    });
    await createStudentCard(oneCard.id, card.id, { remainingSessions: 1, totalSessions: 8 });
    await createStudentCard(twoCards.id, card.id, { remainingSessions: 8, totalSessions: 8 });
    const fewer = await createStudentCard(twoCards.id, card.id, { remainingSessions: 2, totalSessions: 8 });
    await createPendingAttendance(period!.id, arrived.id);

    const { status, body } = await load(lesson.id, period!.id);
    expect(status).toBe(200);
    expect(body.mode).toBe("native");
    expect(body.recordStudentIds).toEqual([arrived.id]);
    const row = (id: number) => body.rows.find((r) => r.id === id)!;

    expect(row(oneCard.id)).toMatchObject({ group: "roster", line: "8 堂卡 · 剩 1 → 0", tag: { label: "最後 1 堂" } });
    expect(row(twoCards.id)).toMatchObject({
      group: "roster",
      tag: { tone: "neutral", label: "2 張卡" },
      defaultCardId: fewer.id,
    });
    expect(row(noCard.id)).toMatchObject({ group: "roster", tag: { tone: "danger", label: "沒卡" } });
    expect(row(outsider.id)).toMatchObject({ group: "other", tag: { label: "沒卡" } });
    expect(row(arrived.id).group).toBe("checked");

    // 預設的那張真的扣得到：照 App 的送法（cardChoices）點名。
    await takeAttendance({
      lessonId: lesson.id,
      lessonPeriodId: period!.id,
      studentIds: [twoCards.id, arrived.id],
      cardChoices: { [String(twoCards.id)]: row(twoCards.id).defaultCardId! },
    });
    const used = await prisma.studentCard.findUniqueOrThrow({ where: { id: fewer.id } });
    expect(used.remainingSessions).toBe(1);
  });

  it("已經點過名的堂交回網頁", async () => {
    const { lesson, period } = await createLesson(classroomId, { withPeriod: true });
    const student = await createStudent(classroomId);
    await takeAttendance({ lessonId: lesson.id, lessonPeriodId: period!.id, studentIds: [student.id] });
    const { body } = await load(lesson.id, period!.id);
    expect(body.mode).toBe("web");
    expect(body.rows).toEqual([]);
  });

  it("別間教室的課拿不到", async () => {
    const other = await createClassroom({ email: "other@test.local" });
    const { lesson, period } = await createLesson(other.id, { withPeriod: true });
    const { status } = await load(lesson.id, period!.id);
    expect(status).toBe(404);
  });
});
