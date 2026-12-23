import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import prisma from "@/lib/prisma";
import { resetDb, createCard, createClassroom, createMember, createStudent, createStudentCard, jsonRequest, routeParams } from "../factories";

const apple = vi.hoisted(() => ({ subject: null as { sub: string; audience: string } | null, revoked: [] as string[] }));
vi.mock("@/lib/oauth", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/oauth")>()),
  verifyAppleSubject: async () => apple.subject,
}));
vi.mock("@/lib/appleAuth", () => ({
  exchangeAppleCode: async (code: string) => `refresh-${code}`,
  revokeAppleToken: async (token: string) => {
    apple.revoked.push(token);
    return true;
  },
}));

import { POST as applePost } from "@/app/api/student-app/apple/route";
import { DELETE as accountDelete } from "@/app/api/student-app/account/route";
import { GET as meGet } from "@/app/api/student-app/me/route";
import { POST as registerPost } from "@/app/api/liff/register/route";
import { POST as claimPost } from "@/app/api/liff/claim/route";
import { pushMessage } from "@/lib/line";
import { generateAppToken } from "@/lib/auth";
import { generateStudentToken, verifyStudentToken } from "@/lib/studentToken";

const SUB = "001.abc";
const IDENTITY = `apple:${SUB}`;
const req = (token: string, method = "GET", body?: unknown) =>
  new Request("http://test.local/x", {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
const signIn = (body: object = { idToken: "x", name: "小安", code: "c1" }) => applePost(jsonRequest("POST", body), routeParams({}));
const remove = (token: string) => accountDelete(req(token, "DELETE"), routeParams({}));

const fetchMock = vi.fn();
let classroomId: number;
beforeEach(async () => {
  await resetDb();
  apple.subject = { sub: SUB, audience: "com.googoocard.app" };
  apple.revoked = [];
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  const classroom = await createClassroom();
  classroomId = classroom.id;
  await prisma.classroom.update({ where: { id: classroomId }, data: { checkinKey: "door" } });
});
afterEach(() => vi.unstubAllGlobals());

describe("學生用 Apple 登入", () => {
  it("換到學生 token，refresh token 存起來但不回傳", async () => {
    const res = await signIn();
    const body = await res.json();
    expect(verifyStudentToken(body.token)).toMatchObject({ lineUserId: IDENTITY, name: "小安" });
    expect(body.teacherToken).toBeNull();
    expect(JSON.stringify(body)).not.toContain("refresh-c1");
    expect(await prisma.studentAppleAccount.findUniqueOrThrow({ where: { identity: IDENTITY } })).toMatchObject({
      refreshToken: "refresh-c1",
      clientId: "com.googoocard.app",
    });
  });

  it("ID token 不對 → 401", async () => {
    apple.subject = null;
    expect((await signIn()).status).toBe(401);
  });

  it("掃門口 QR 登記：Apple 的名字不當成 LINE 名稱，也不會打 LINE API", async () => {
    const { token } = await (await signIn()).json();
    expect((await registerPost(req(token, "POST", { key: "door", name: "小安" }))).status).toBe(200);
    const student = await prisma.student.findFirstOrThrow({ where: { lineUserId: IDENTITY } });
    expect(student).toMatchObject({ name: "小安", lineDisplayName: null });
    expect(await pushMessage(IDENTITY, [])).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("連過老師帳號的 Apple 學生，登入時一起拿到老師 token", async () => {
    const member = await createMember(classroomId);
    await prisma.user.update({ where: { id: member.id }, data: { lineUserId: IDENTITY } });
    expect((await (await signIn()).json()).teacherToken).toEqual(expect.any(String));
  });
});

describe("學生刪除帳號", () => {
  async function bound(identity: string) {
    const student = await createStudent(classroomId, { name: "小安" });
    await prisma.student.update({
      where: { id: student.id },
      data: { lineUserId: identity, lineDisplayName: "An", avatarUrl: "https://profile.line-scdn.net/abc" },
    });
    const card = await createCard(classroomId, { name: "六堂卡" });
    await createStudentCard(student.id, card.id, { remainingSessions: 3, totalSessions: 6 });
    await prisma.studentPushToken.create({ data: { token: "ExponentPushToken[p]", lineUserId: identity, platform: "ios" } });
    await prisma.lineAccount.create({ data: { lineUserId: identity, selectedStudentId: student.id } });
    return student;
  }

  it("登入、LINE 資料、推播清掉；名字和課卡留著，之後能再認領", async () => {
    const student = await bound("Uan");
    const member = await createMember(classroomId);
    await prisma.user.update({ where: { id: member.id }, data: { lineUserId: "Uan" } });
    await prisma.event.createMany({
      data: ["掃現場 QR 從名單認領 · LINE 名稱「An」", "LINE 名稱「An」 · 原本綁在「小明」", "LINE 名稱「An」"].map((description) => ({
        title: "綁定 LINE",
        description,
        studentId: student.id,
        resourceType: "student",
        resourceId: student.id,
      })),
    });
    const token = generateStudentToken({ lineUserId: "Uan" });
    expect((await (await meGet(req(token), routeParams({}))).json()).students).toEqual([
      expect.objectContaining({ id: student.id, remainingSessions: 3 }),
    ]);

    expect((await remove(token)).status).toBe(200);
    const after = await prisma.student.findUniqueOrThrow({ where: { id: student.id }, include: { studentCards: true } });
    expect(after).toMatchObject({ name: "小安", lineUserId: null, lineDisplayName: null, archivedAt: null });
    expect(after.accountDeletedAt).not.toBeNull();
    expect(after.avatarUrl).not.toContain("line-scdn");
    expect(after.studentCards[0].remainingSessions).toBe(3);
    expect(await prisma.lineAccount.count({ where: { lineUserId: "Uan" } })).toBe(0);
    expect(await prisma.studentPushToken.count({ where: { lineUserId: "Uan" } })).toBe(0);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: member.id } })).lineUserId).toBeNull();
    expect((await (await meGet(req(token), routeParams({}))).json()).students).toEqual([]);

    const bindings = await prisma.event.findMany({ where: { studentId: student.id, title: "綁定 LINE" }, orderBy: { id: "asc" } });
    expect(bindings.map((e) => e.description)).toEqual(["掃現場 QR 從名單認領", "原本綁在「小明」", ""]);

    const again = generateStudentToken({ lineUserId: "Unew" });
    expect((await claimPost(req(again, "POST", { key: "door", studentId: student.id }))).status).toBe(200);
    expect(await prisma.student.findUniqueOrThrow({ where: { id: student.id } })).toMatchObject({
      lineUserId: "Unew",
      accountDeletedAt: null,
    });
  });

  it("Apple：撤銷授權並刪掉 refresh token", async () => {
    const { token } = await (await signIn()).json();
    await bound(IDENTITY);
    await remove(token);
    expect(apple.revoked).toEqual(["refresh-c1"]);
    expect(await prisma.studentAppleAccount.count()).toBe(0);
  });

  it("同一個 Apple 也是老師的登入方式：不撤銷，老師帳號不動", async () => {
    const member = await createMember(classroomId);
    await prisma.user.update({ where: { id: member.id }, data: { appleSub: SUB } });
    const { token } = await (await signIn()).json();
    await remove(token);
    expect(apple.revoked).toEqual([]);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: member.id } })).toMatchObject({ appleSub: SUB, deletedAt: null });
  });

  it("老師的 token 不能用", async () => {
    expect((await remove(generateAppToken(1))).status).toBe(401);
  });
});
