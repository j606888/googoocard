import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import prisma from "@/lib/prisma";
import {
  resetDb,
  createClassroom,
  createDanceStyles,
  createLesson,
  createStudent,
  createPendingAttendance,
  jsonRequest,
  routeParams,
  type DanceStyleIds,
} from "../factories";

const auth = vi.hoisted(() => ({ userId: 1, classroomId: 0 as number | undefined }));
vi.mock("@/lib/auth", () => ({
  decodeAuthToken: async () => auth,
}));

import { POST as tokensPost, GET as tokensGet } from "@/app/api/mcp-tokens/route";
import { DELETE as tokenDelete } from "@/app/api/mcp-tokens/[id]/route";
import { POST as mcpBearer, GET as mcpGet } from "@/app/api/mcp/route";
import { POST as mcpUrl } from "@/app/api/mcp/[token]/route";

let rpcId = 0;
const rpc = (token: string, method: string, params?: unknown) =>
  mcpUrl(
    new Request("http://test.local/api/mcp/x", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
    }),
    routeParams({ token })
  );
const call = async (token: string, name: string, args: unknown = {}) => {
  const res = await rpc(token, "tools/call", { name, arguments: args });
  const body = await res.json();
  if (!body.result) throw new Error(`${res.status} ${JSON.stringify(body)}`);
  return body.result as { isError?: boolean; structuredContent?: any; content: { text: string }[] };
};

describe("AI 助手（MCP）", () => {
  let classroomId: number;
  let styles: DanceStyleIds;
  let token: string;

  beforeEach(async () => {
    await resetDb();
    classroomId = (await createClassroom({ name: "Hustle Hustle" })).id;
    auth.classroomId = classroomId;
    auth.userId = 1;
    styles = await createDanceStyles(classroomId);
    token = (await (await tokensPost(jsonRequest("POST", { name: "我的 Claude" }), routeParams({}))).json()).token;
  });
  afterEach(() => vi.useRealTimers());

  describe("connections", () => {
    it("the plain token is returned once; the list never shows it; revoke kills it", async () => {
      expect(token).toMatch(/^gct_/);
      const { tokens } = await (await tokensGet(jsonRequest("GET"), routeParams({}))).json();
      expect(tokens).toHaveLength(1);
      expect(JSON.stringify(tokens)).not.toContain(token);
      expect(tokens[0]).toMatchObject({ name: "我的 Claude", tokenPrefix: token.slice(0, 8) });

      expect((await rpc(token, "ping")).status).toBe(200);
      await tokenDelete(jsonRequest("DELETE"), routeParams({ id: String(tokens[0].id) }));
      expect((await rpc(token, "ping")).status).toBe(401);
    });

    it("stops working the moment its owner leaves the classroom; junk tokens are 401", async () => {
      await prisma.membership.deleteMany({ where: { classroomId } });
      expect((await rpc(token, "ping")).status).toBe(401);
      expect((await rpc("gct_nope", "ping")).status).toBe(401);
    });

    it("also accepts Authorization: Bearer; GET is 405", async () => {
      const res = await mcpBearer(
        new Request("http://test.local/api/mcp", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
        })
      );
      expect(res.status).toBe(200);
      expect(mcpGet().status).toBe(405);
    });
  });

  it("initialize / notifications / tools/list follow the protocol", async () => {
    const init = await (await rpc(token, "initialize", { protocolVersion: "2025-06-18", capabilities: {} })).json();
    expect(init.result.protocolVersion).toBe("2025-06-18");
    expect(init.result.capabilities.tools).toBeDefined();
    expect(init.result.instructions).toContain("preview_schedule_changes");

    const note = await mcpUrl(
      new Request("http://test.local/api/mcp/x", {
        method: "POST",
        body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
      }),
      routeParams({ token })
    );
    expect(note.status).toBe(202);

    const list = await (await rpc(token, "tools/list")).json();
    expect(list.result.tools.map((t: { name: string }) => t.name)).toEqual([
      "get_classroom",
      "list_schedule",
      "preview_schedule_changes",
      "apply_schedule_changes",
    ]);
    expect((await (await rpc(token, "nope/method")).json()).error.code).toBe(-32601);
  });

  it("get_classroom lists styles, locations and in-progress lessons with ids", async () => {
    const { lesson } = await createLesson(classroomId, { name: "Zouk 初階", danceStyleId: styles.ZOUK });
    const result = await call(token, "get_classroom");
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent.classroom).toBe("Hustle Hustle");
    expect(result.structuredContent.danceStyles.map((s: { name: string }) => s.name)).toContain("Zouk");
    expect(result.structuredContent.lessons).toEqual([
      expect.objectContaining({ id: lesson.id, name: "Zouk 初階", danceStyle: { id: styles.ZOUK, name: "Zouk" } }),
    ]);
  });

  describe("preview → apply", () => {
    it("preview writes nothing; apply with the same operations + token writes them all", async () => {
      const { lesson } = await createLesson(classroomId, { name: "Zouk 初階", danceStyleId: styles.ZOUK });
      // 2027-01-15 19:30 Taipei — to be cancelled
      const old = await prisma.lessonPeriod.create({
        data: { lessonId: lesson.id, startTime: new Date("2027-01-15T11:30:00Z"), endTime: new Date("2027-01-15T12:30:00Z") },
      });
      const operations = [
        { type: "add_event", event: { kind: "trial", startDate: "2027-01-08", startTime: "19:30", endTime: "20:30", danceStyleId: styles.ZOUK } },
        { type: "add_event", event: { kind: "closed", startDate: "2027-01-15", danceStyleId: styles.ZOUK } },
        { type: "delete_period", periodId: old.id },
        { type: "add_period", lessonId: lesson.id, date: "2027-01-22", startTime: "19:30", endTime: "20:30" },
        { type: "add_event", event: { kind: "event", title: "ZOUK ATOMS", startDate: "2027-01-23", endDate: "2027-01-24" } },
      ];

      const preview = (await call(token, "preview_schedule_changes", { operations })).structuredContent;
      expect(preview.ok).toBe(true);
      expect(preview.errors).toEqual([]);
      expect(preview.warnings).toEqual([]); // the cancelled day's period is deleted in the same plan
      expect(preview.summary).toEqual([
        "#1 新增 1/8（五） 19:30–20:30 體驗課 · Zouk",
        "#2 新增 1/15（五） 全天 Zouk 停課",
        "#3 刪除時段 1/15（五） 19:30–20:30 「Zouk 初階」",
        "#4 排課 1/22（五） 19:30–20:30 「Zouk 初階」",
        "#5 新增 1/23（六）–1/24（日） 全天 ZOUK ATOMS［活動］",
      ]);
      expect(await prisma.scheduleEvent.count()).toBe(0);
      expect(await prisma.lessonPeriod.count()).toBe(1);

      const applied = (
        await call(token, "apply_schedule_changes", { operations, confirmationToken: preview.confirmationToken })
      ).structuredContent;
      expect(applied.ok).toBe(true);
      expect(applied.applied).toHaveLength(5);
      expect(await prisma.scheduleEvent.count()).toBe(3);
      const periods = await prisma.lessonPeriod.findMany();
      expect(periods.map((p) => p.startTime.toISOString())).toEqual(["2027-01-22T11:30:00.000Z"]);
    });

    it("apply refuses changed operations, a foreign classroom's token, and an expired token — writing nothing", async () => {
      const operations = [{ type: "add_event", event: { kind: "party", startDate: "2027-01-24", startTime: "20:30" } }];
      const { confirmationToken } = (await call(token, "preview_schedule_changes", { operations })).structuredContent;

      const tampered = [{ type: "add_event", event: { kind: "party", startDate: "2027-01-25", startTime: "20:30" } }];
      const res1 = await call(token, "apply_schedule_changes", { operations: tampered, confirmationToken });
      expect(res1.isError).toBe(true);
      expect(res1.structuredContent).toMatchObject({ ok: false, reason: "mismatch" });

      // Same operations, another classroom's connection.
      const other = await createClassroom({ name: "Other", email: "o@test.local" });
      auth.classroomId = other.id;
      auth.userId = (await prisma.user.findFirstOrThrow({ where: { email: "o@test.local" } })).id;
      const otherToken = (await (await tokensPost(jsonRequest("POST", { name: "x" }), routeParams({}))).json()).token;
      const r2 = (await call(otherToken, "apply_schedule_changes", { operations, confirmationToken })).structuredContent;
      expect(r2).toMatchObject({ ok: false, reason: "mismatch" });

      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(Date.now() + 31 * 60 * 1000));
      const r3 = (await call(token, "apply_schedule_changes", { operations, confirmationToken })).structuredContent;
      expect(r3).toMatchObject({ ok: false, reason: "expired" });

      expect(await prisma.scheduleEvent.count()).toBe(0);
    });

    it("preview reports errors per operation — no token — for attended periods and other classrooms' ids", async () => {
      const { lesson } = await createLesson(classroomId, { name: "Hustle 中階", danceStyleId: styles.HUSTLE });
      const attended = await prisma.lessonPeriod.create({
        data: { lessonId: lesson.id, startTime: new Date("2027-01-07T11:30:00Z"), endTime: new Date("2027-01-07T12:30:00Z") },
      });
      await createPendingAttendance(attended.id, (await createStudent(classroomId)).id);
      const other = await createClassroom({ name: "Other", email: "o@test.local" });
      const { lesson: foreignLesson } = await createLesson(other.id, { name: "別間" });
      const foreignEvent = await prisma.scheduleEvent.create({
        data: { classroomId: other.id, kind: "party", startDate: new Date("2027-01-24"), endDate: new Date("2027-01-24") },
      });

      const preview = (
        await call(token, "preview_schedule_changes", {
          operations: [
            { type: "delete_period", periodId: attended.id },
            { type: "add_period", lessonId: foreignLesson.id, date: "2027-01-22", startTime: "19:30", endTime: "20:30" },
            { type: "delete_event", eventId: foreignEvent.id },
            { type: "add_event", event: { kind: "practice", startDate: "2027-01-22", startTime: "20:30" } },
          ],
        })
      ).structuredContent;
      expect(preview.ok).toBe(false);
      expect(preview.confirmationToken).toBeUndefined();
      expect(preview.errors.map((e: { index: number }) => e.index)).toEqual([0, 1, 2]);
      expect(preview.errors[0].message).toContain("出席紀錄");
    });

    it("schema errors (unknown kind, end before start) come back as a readable tool error", async () => {
      const result = await call(token, "preview_schedule_changes", { operations: [{ type: "add_event", event: { kind: "nope" } }] });
      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain("參數不對");
      const backwards = await call(token, "preview_schedule_changes", {
        operations: [{ type: "add_event", event: { kind: "practice", startDate: "2027-01-22", startTime: "23:00", endTime: "22:00" } }],
      });
      expect(backwards.isError).toBe(true);
    });
  });

  it("list_schedule shows the month's periods and events with ids", async () => {
    const { lesson } = await createLesson(classroomId, { name: "Zouk 初階", danceStyleId: styles.ZOUK });
    const period = await prisma.lessonPeriod.create({
      data: { lessonId: lesson.id, startTime: new Date("2027-01-22T11:30:00Z"), endTime: new Date("2027-01-22T12:30:00Z") },
    });
    await prisma.scheduleEvent.create({
      data: { classroomId, kind: "closed", danceStyleId: styles.ZOUK, startDate: new Date("2027-01-15"), endDate: new Date("2027-01-15") },
    });
    const { structuredContent } = await call(token, "list_schedule", { month: "2027-01" });
    expect(structuredContent.periods).toEqual([
      expect.objectContaining({ periodId: period.id, lessonId: lesson.id, date: "2027-01-22", startTime: "19:30", endTime: "20:30" }),
    ]);
    expect(structuredContent.events).toEqual([expect.objectContaining({ kind: "closed", kindLabel: "停課", danceStyle: "Zouk" })]);
  });
});
