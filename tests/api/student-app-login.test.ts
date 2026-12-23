import crypto from "crypto";
import jwt from "jsonwebtoken";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import prisma from "@/lib/prisma";
import { resetDb, createClassroom, createMember, createStudent, jsonRequest, routeParams } from "../factories";

const jar = vi.hoisted(() => ({ bearer: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => {} }),
  headers: async () => new Headers(jar.bearer ? { authorization: `Bearer ${jar.bearer}` } : {}),
}));

import { GET as startGet } from "@/app/api/student-app/line/start/route";
import { GET as callbackGet } from "@/app/api/student-app/line/callback/route";
import { POST as sessionPost } from "@/app/api/student-app/session/route";
import { POST as tokenPost } from "@/app/api/student-app/token/route";
import { DELETE as linkDelete, GET as linkGet, POST as linkPost } from "@/app/api/student-app/link/route";
import { GET as studentMeGet } from "@/app/api/student-app/me/route";
import { GET as liffMeGet } from "@/app/api/liff/me/route";
import { GET as todosGet } from "@/app/api/todos/route";
import { generateAppToken } from "@/lib/auth";
import { generateStudentToken, signLoginGrant, signLoginState } from "@/lib/studentToken";

const verifier = "v".repeat(43);
const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
const BASE = "http://test.local/api/student-app";

const start = (c: string) => startGet(new Request(`${BASE}/line/start?challenge=${c}`), routeParams({}));
const callback = (params: Record<string, string>) =>
  callbackGet(new Request(`${BASE}/line/callback?${new URLSearchParams(params)}`), routeParams({}));
const session = (body: unknown) => sessionPost(jsonRequest("POST", body), routeParams({}));
const withBearer = (token: string) =>
  new Request("http://test.local/x", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
const refresh = (token: string) => tokenPost(withBearer(token), routeParams({}));
const liffMe = (token: string) =>
  liffMeGet(new Request("http://test.local/api/liff/me", { headers: { Authorization: `Bearer ${token}` } }));
const appParams = (res: Response) => new URL(res.headers.get("location")!).searchParams;

const fetchMock = vi.fn();

beforeEach(async () => {
  await resetDb();
  jar.bearer = undefined;
  vi.stubEnv("LINE_LOGIN_CHANNEL_ID", "123");
  vi.stubEnv("LINE_LOGIN_CHANNEL_SECRET", "shh");
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("學生用 LINE 登入 App", () => {
  it("start 轉去 LINE，帶簽過的 state 和這個網站的 callback", async () => {
    const res = await start(challenge);
    const url = new URL(res.headers.get("location")!);
    expect(url.host).toBe("access.line.me");
    expect(url.searchParams.get("redirect_uri")).toBe(`${BASE}/line/callback`);
    expect(jwt.decode(url.searchParams.get("state")!)).toMatchObject({ challenge });
  });

  it("challenge 格式不對 → 400；沒設 secret → 503", async () => {
    expect((await start("short")).status).toBe(400);
    vi.stubEnv("LINE_LOGIN_CHANNEL_SECRET", "");
    expect((await start(challenge)).status).toBe(503);
  });

  it("取消、state 不對、LINE 不給 token → 帶錯誤回 App，不給 grant", async () => {
    const state = signLoginState(challenge);
    expect(appParams(await callback({ state, error: "access_denied" })).get("error")).toBe("canceled");
    expect(appParams(await callback({ state: "bad", code: "c" })).get("error")).toBe("expired");
    fetchMock.mockResolvedValue(new Response("{}", { status: 400 }));
    const res = appParams(await callback({ state, code: "c" }));
    expect(res.get("error")).toBe("failed");
    expect(res.get("grant")).toBeNull();
  });

  it("grant 要配對的 verifier 才換得到 token；state 不能當 grant 用", async () => {
    const grant = signLoginGrant({ lineUserId: "U1" }, challenge);
    expect((await session({ grant, verifier: "x".repeat(43) })).status).toBe(401);
    expect((await session({ grant: signLoginState(challenge), verifier })).status).toBe(401);
    expect((await session({ grant, verifier })).status).toBe(200);
  });

  // line.ts 在載入時讀 channel id，所以 LINE 的 verify 這一步用真的 grant 代替。
  it("換到的 token 可以打學生頁的 API，看到自己的課卡", async () => {
    const classroom = await createClassroom();
    const student = await createStudent(classroom.id, { name: "Amy" });
    await prisma.student.update({ where: { id: student.id }, data: { lineUserId: "U1", lineDisplayName: "新名字" } });

    const { token } = await (
      await session({ grant: signLoginGrant({ lineUserId: "U1", name: "舊名字" }, challenge), verifier })
    ).json();
    const res = await liffMe(token);
    expect(res.status).toBe(200);
    expect((await res.json()).id).toBe(student.id);
    // token 裡是登入當時的名字，不能蓋掉後來更新的
    const after = await prisma.student.findUniqueOrThrow({ where: { id: student.id } });
    expect(after.lineDisplayName).toBe("新名字");

    // 解除綁定立刻生效
    await prisma.student.update({ where: { id: student.id }, data: { lineUserId: null } });
    expect((await liffMe(token)).status).toBe(403);
  });
});

describe("學生 token 與老師 token 不通用", () => {
  it("學生 token 可以換新；LIFF ID token、老師 token、被改過的都不行", async () => {
    const token = generateStudentToken({ lineUserId: "U1" });
    expect((await refresh(token)).status).toBe(200);
    expect((await refresh("line-id-token")).status).toBe(401);
    expect((await refresh("gcs." + generateAppToken(1))).status).toBe(401);
    expect((await refresh(token + "x")).status).toBe(401);
  });

  it("學生 token 打老師的 API → 401", async () => {
    await createClassroom();
    const token = generateStudentToken({ lineUserId: "U1" });
    for (const bearer of [token, token.slice(4)]) {
      jar.bearer = bearer;
      expect((await todosGet(new Request("http://test.local/api/todos"), routeParams({}))).status).toBe(401);
    }
  });
});

describe("同一個人是老師也是學生", () => {
  const link = (studentToken: string) => linkPost(jsonRequest("POST", { studentToken }), routeParams({}));
  const lineLogin = async (lineUserId: string) =>
    (await session({ grant: signLoginGrant({ lineUserId }, challenge), verifier })).json();

  it("連結後：用 LINE 登入拿到老師 token，用老師帳號登入拿到學生 token；解除後都沒有", async () => {
    const classroom = await createClassroom();
    const student = await createStudent(classroom.id, { name: "Amy" });
    await prisma.student.update({ where: { id: student.id }, data: { lineUserId: "U1" } });
    expect((await lineLogin("U1")).teacherToken).toBeNull();

    jar.bearer = generateAppToken(1);
    expect((await link(generateStudentToken({ lineUserId: "U1" }))).status).toBe(200);

    const { token } = await (await linkGet(jsonRequest("GET"), routeParams({}))).json();
    const me = await (
      await studentMeGet(new Request("http://test.local/x", { headers: { Authorization: `Bearer ${token}` } }), routeParams({}))
    ).json();
    expect(me.students).toEqual([
      { id: student.id, name: "Amy", remainingSessions: 0, classroom: { id: classroom.id, name: classroom.name } },
    ]);

    // LINE 那邊拿到的老師 token 真的能用
    jar.bearer = (await lineLogin("U1")).teacherToken;
    expect((await todosGet(new Request("http://test.local/api/todos"), routeParams({}))).status).toBe(200);

    expect((await linkDelete(jsonRequest("DELETE"), routeParams({}))).status).toBe(200);
    expect((await lineLogin("U1")).teacherToken).toBeNull();
    expect((await (await linkGet(jsonRequest("GET"), routeParams({}))).json()).token).toBeNull();
  });

  it("同一個 LINE 不能連兩個帳號；假的學生 token、沒登入都不行", async () => {
    const classroom = await createClassroom();
    const other = await createMember(classroom.id, { email: "other@test.local" });
    const token = generateStudentToken({ lineUserId: "U1" });
    expect((await link(token)).status).toBe(401);
    jar.bearer = generateAppToken(1);
    expect((await link("fake")).status).toBe(401);
    expect((await link(token)).status).toBe(200);
    jar.bearer = generateAppToken(other.id);
    expect((await link(token)).status).toBe(409);
  });
});
