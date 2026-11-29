import { describe, it, expect, beforeEach, vi } from "vitest";
import prisma from "@/lib/prisma";
import {
  resetDb,
  createClassroom,
  createStudent,
  createCard,
  createStudentCard,
  jsonRequest,
  routeParams,
} from "../factories";

const auth = vi.hoisted(() => ({ userId: 0, classroomId: 0 }));
vi.mock("@/lib/auth", () => ({
  decodeAuthToken: async () => auth,
}));

import { POST } from "@/app/api/students/[id]/student-cards/merge/route";

function merge(studentId: number, body: { studentCardIds: number[]; targetCardId: number; note?: string }) {
  return POST(jsonRequest("POST", body), routeParams({ id: String(studentId) }));
}

describe("POST /api/students/[id]/student-cards/merge", () => {
  let classroomId: number;

  beforeEach(async () => {
    await resetDb();
    const classroom = await createClassroom();
    classroomId = classroom.id;
    auth.classroomId = classroomId;
    auth.userId = classroom.ownerId;
  });

  it("兩張各剩 1 堂 → 一張 2 堂的新卡，價值 = 剩餘價值加總，舊卡停用並連到新卡", async () => {
    const student = await createStudent(classroomId);
    const pack = await createCard(classroomId, { name: "Zouk 8堂", price: 3200, sessions: 8 });
    const single = await createCard(classroomId, { name: "Zouk單堂", price: 450, sessions: 1 });
    const a = await createStudentCard(student.id, pack.id, { totalSessions: 8, remainingSessions: 1, finalPrice: 3200 });
    const b = await createStudentCard(student.id, single.id, { totalSessions: 1, remainingSessions: 1, finalPrice: 400 });

    const res = await merge(student.id, { studentCardIds: [a.id, b.id], targetCardId: pack.id });
    expect(res.status).toBe(200);
    const created = await res.json();

    expect(created.cardId).toBe(pack.id);
    expect(created.origin).toBe("CONVERSION");
    expect(created.totalSessions).toBe(2);
    expect(created.remainingSessions).toBe(2);
    expect(created.finalPrice).toBe(800); // 400 + 400
    expect(created.isPaid).toBe(true);
    expect(created.serialNumber).toBe(3);
    expect(created.note).toBe("由 #A0001「Zouk 8堂」剩 1 堂、#A0002「Zouk單堂」剩 1 堂合併而來。");

    const olds = await prisma.studentCard.findMany({ where: { id: { in: [a.id, b.id] } }, orderBy: { id: "asc" } });
    for (const old of olds) {
      expect(old.expiredAt).not.toBeNull();
      expect(old.convertedToId).toBe(created.id);
      expect(old.remainingSessions).toBe(1);
    }
    expect(olds[0].note).toBe("已合併到 #A0003「Zouk 8堂」2 堂（這張剩 1 堂），故停用。");

    const event = await prisma.event.findFirstOrThrow({ where: { studentId: student.id } });
    expect(event.title).toBe("課卡合併");
  });

  it("新卡的卡種不是其中一張的 → 400", async () => {
    const student = await createStudent(classroomId);
    const pack = await createCard(classroomId, { name: "8堂" });
    const other = await createCard(classroomId, { name: "別的" });
    const a = await createStudentCard(student.id, pack.id, { remainingSessions: 1 });
    const b = await createStudentCard(student.id, pack.id, { remainingSessions: 1 });

    const res = await merge(student.id, { studentCardIds: [a.id, b.id], targetCardId: other.id });
    expect(res.status).toBe(400);
  });

  it("未付款、已停用、體驗卡都不能合併，什麼都不寫", async () => {
    const student = await createStudent(classroomId);
    const pack = await createCard(classroomId, { name: "8堂" });
    const trial = await createCard(classroomId, { name: "體驗", isTrial: true, price: 0, sessions: 1 });
    const ok = await createStudentCard(student.id, pack.id, { remainingSessions: 1 });
    const unpaid = await createStudentCard(student.id, pack.id, { remainingSessions: 1, isPaid: false });
    const trialCard = await createStudentCard(student.id, trial.id, { totalSessions: 1, remainingSessions: 1, finalPrice: 0 });
    const ended = await createStudentCard(student.id, pack.id, { remainingSessions: 1 });
    await prisma.studentCard.update({ where: { id: ended.id }, data: { expiredAt: new Date() } });

    for (const bad of [unpaid, trialCard, ended]) {
      const res = await merge(student.id, { studentCardIds: [ok.id, bad.id], targetCardId: pack.id });
      expect(res.status).toBe(400);
    }
    expect(await prisma.studentCard.count({ where: { studentId: student.id } })).toBe(4);
    const untouched = await prisma.studentCard.findUniqueOrThrow({ where: { id: ok.id } });
    expect(untouched.expiredAt).toBeNull();
  });

  it("別的學生的卡 → 404", async () => {
    const student = await createStudent(classroomId);
    const someone = await createStudent(classroomId);
    const pack = await createCard(classroomId, { name: "8堂" });
    const a = await createStudentCard(student.id, pack.id, { remainingSessions: 1 });
    const b = await createStudentCard(someone.id, pack.id, { remainingSessions: 1 });

    const res = await merge(student.id, { studentCardIds: [a.id, b.id], targetCardId: pack.id });
    expect(res.status).toBe(404);
  });

  it("只給一張 → 400", async () => {
    const student = await createStudent(classroomId);
    const pack = await createCard(classroomId, { name: "8堂" });
    const a = await createStudentCard(student.id, pack.id, { remainingSessions: 1 });

    const res = await merge(student.id, { studentCardIds: [a.id, a.id], targetCardId: pack.id });
    expect(res.status).toBe(400);
  });
});
