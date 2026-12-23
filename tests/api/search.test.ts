import { describe, it, expect, beforeEach, vi } from "vitest";
import prisma from "@/lib/prisma";
import { resetDb, createClassroom, createStudent, createCard, createStudentCard, createLesson } from "../factories";

const auth = vi.hoisted(() => ({ userId: 1, classroomId: 0 }));
vi.mock("@/lib/auth", () => ({ decodeAuthToken: async () => auth }));

import { GET } from "@/app/api/search/route";
import { formatCardSerial } from "@/lib/cardSerial";

const search = async (q: string) => {
  const res = await GET(new Request(`http://test.local/api/search?q=${encodeURIComponent(q)}`), {
    params: Promise.resolve({}),
  });
  return res.json();
};

describe("GET /api/search（全站搜尋）", () => {
  let classroomId: number;

  beforeEach(async () => {
    await resetDb();
    classroomId = (await createClassroom()).id;
    auth.classroomId = classroomId;
  });

  it("空字串什麼都不回", async () => {
    await createStudent(classroomId, { name: "Amy" });
    expect(await search("  ")).toEqual({ students: [], lessons: [], cards: [] });
  });

  it("學生名字、課名不分大小寫；封存的學生排後面", async () => {
    const archived = await createStudent(classroomId, { name: "Amy 舊" });
    await prisma.student.update({ where: { id: archived.id }, data: { archivedAt: new Date() } });
    const amy = await createStudent(classroomId, { name: "amy lin" });
    await createStudent(classroomId, { name: "Bob" });
    const { lesson } = await createLesson(classroomId, { name: "Amy 的 Bachata" });

    const result = await search("AMY");
    expect(result.students).toEqual([
      { id: amy.id, name: "amy lin", archived: false },
      { id: archived.id, name: "Amy 舊", archived: true },
    ]);
    expect(result.lessons.map((l: { id: number }) => l.id)).toEqual([lesson.id]);
    expect(result.cards).toEqual([]);
  });

  it("打卡號找到那張卡和持有人", async () => {
    const student = await createStudent(classroomId, { name: "小明" });
    const card = await createCard(classroomId, { name: "進階6堂" });
    const sc = await createStudentCard(student.id, card.id);
    const row = await prisma.studentCard.findUniqueOrThrow({ where: { id: sc.id } });

    const result = await search(formatCardSerial(row.serialNumber).toLowerCase());
    expect(result.cards).toEqual([
      {
        id: sc.id,
        serial: formatCardSerial(row.serialNumber),
        cardName: "進階6堂",
        studentId: student.id,
        studentName: "小明",
        remainingSessions: row.remainingSessions,
      },
    ]);
  });

  it("別間教室的學生、課、卡都找不到", async () => {
    const other = (await createClassroom({ email: "other@test.local" })).id;
    const student = await createStudent(other, { name: "Amy" });
    await createLesson(other, { name: "Amy class" });
    const card = await createCard(other, { name: "卡" });
    const sc = await createStudentCard(student.id, card.id);
    const row = await prisma.studentCard.findUniqueOrThrow({ where: { id: sc.id } });

    expect(await search("amy")).toEqual({ students: [], lessons: [], cards: [] });
    expect((await search(formatCardSerial(row.serialNumber))).cards).toEqual([]);
  });
});
