import { describe, it, expect, beforeEach, vi } from "vitest";
import prisma from "@/lib/prisma";
import {
  resetDb,
  createClassroom,
  createDanceStyles,
  createLesson,
  createLocation,
  jsonRequest,
  routeParams,
  type DanceStyleIds,
} from "../factories";

const auth = vi.hoisted(() => ({ userId: 1, classroomId: 0 as number | undefined }));
vi.mock("@/lib/auth", () => ({
  decodeAuthToken: async () => auth,
}));

import { GET, POST } from "@/app/api/schedule-events/route";
import { PATCH, DELETE } from "@/app/api/schedule-events/[id]/route";

const get = (from: string, to: string) =>
  GET(new Request(`http://test.local/api/schedule-events?from=${from}&to=${to}`), routeParams({}));
const post = (body: unknown) => POST(jsonRequest("POST", body), routeParams({}));
const patch = (id: number, body: unknown) => PATCH(jsonRequest("PATCH", body), routeParams({ id: String(id) }));
const del = (id: number) => DELETE(jsonRequest("DELETE"), routeParams({ id: String(id) }));

describe("/api/schedule-events", () => {
  let classroomId: number;
  let styles: DanceStyleIds;

  beforeEach(async () => {
    await resetDb();
    classroomId = (await createClassroom()).id;
    auth.classroomId = classroomId;
    styles = await createDanceStyles(classroomId);
  });

  it("creates a timed event; a one-day event gets endDate = startDate; blanks become null", async () => {
    const res = await post({
      kind: "trial",
      startDate: "2027-01-08",
      startTime: "19:30",
      endTime: "20:30",
      danceStyleId: styles.ZOUK,
      title: "",
      note: " ",
    });
    expect(res.status).toBe(200);
    const { event, conflicts } = await res.json();
    expect(event).toEqual({
      id: expect.any(Number),
      kind: "trial",
      title: null,
      startDate: "2027-01-08",
      endDate: "2027-01-08",
      startTime: "19:30",
      endTime: "20:30",
      danceStyleId: styles.ZOUK,
      locationId: null,
      note: null,
      url: null,
    });
    expect(conflicts).toEqual([]);
  });

  it("GET returns events overlapping the range — multi-day ones included — and only this classroom's", async () => {
    await post({ kind: "event", title: "ZOUK ATOMS", startDate: "2027-01-23", endDate: "2027-01-24" });
    await post({ kind: "party", startDate: "2027-02-05", startTime: "20:30" });
    const other = await createClassroom({ name: "Other", email: "o@test.local" });
    await prisma.scheduleEvent.create({
      data: { classroomId: other.id, kind: "party", startDate: new Date("2027-01-24"), endDate: new Date("2027-01-24") },
    });

    const body = await (await get("2027-01-24", "2027-01-31")).json();
    expect(body.events.map((e: { title: string | null }) => e.title)).toEqual(["ZOUK ATOMS"]);
  });

  it("停課 is always all day, and reports the lesson periods still on those days (matching style only)", async () => {
    const { lesson: zouk } = await createLesson(classroomId, { name: "Zouk 初階", danceStyleId: styles.ZOUK });
    const { lesson: hustle } = await createLesson(classroomId, { name: "Hustle 初階", danceStyleId: styles.HUSTLE });
    // 2027-01-15 20:00 Taipei
    const at = new Date("2027-01-15T12:00:00Z");
    const zoukPeriod = await prisma.lessonPeriod.create({
      data: { lessonId: zouk.id, startTime: at, endTime: new Date(at.getTime() + 3600_000) },
    });
    await prisma.lessonPeriod.create({
      data: { lessonId: hustle.id, startTime: at, endTime: new Date(at.getTime() + 3600_000) },
    });

    const res = await post({
      kind: "closed",
      startDate: "2027-01-15",
      startTime: "19:30",
      danceStyleId: styles.ZOUK,
    });
    const { event, conflicts } = await res.json();
    expect(event.startTime).toBeNull();
    expect(conflicts).toEqual([
      expect.objectContaining({ periodId: zoukPeriod.id, lessonId: zouk.id, lessonName: "Zouk 初階", attendanceCount: 0 }),
    ]);
    // Nothing deleted by the 停課 itself.
    expect(await prisma.lessonPeriod.count()).toBe(2);
  });

  it("rejects bad ranges, foreign styles/locations, and non-http links", async () => {
    expect((await post({ kind: "practice", startDate: "2027-01-10", endDate: "2027-01-09" })).status).toBe(400);
    expect((await post({ kind: "practice", startDate: "2027-01-10", startTime: "21:00", endTime: "20:00" })).status).toBe(400);
    expect((await post({ kind: "practice", startDate: "2027-01-10", endTime: "20:00" })).status).toBe(400);
    expect((await post({ kind: "nope", startDate: "2027-01-10" })).status).toBe(400);
    expect((await post({ kind: "event", startDate: "2027-01-10", url: "javascript:alert(1)" })).status).toBe(400);

    const other = await createClassroom({ name: "Other", email: "o@test.local" });
    const foreignStyle = await prisma.danceStyle.create({ data: { classroomId: other.id, name: "X", color: "green" } });
    const foreignLocation = await createLocation(other.id);
    expect((await post({ kind: "practice", startDate: "2027-01-10", danceStyleId: foreignStyle.id })).status).toBe(400);
    expect((await post({ kind: "practice", startDate: "2027-01-10", locationId: foreignLocation.id })).status).toBe(400);
    expect(await prisma.scheduleEvent.count()).toBe(0);
  });

  it("PATCH keeps omitted fields, clears with null, and drags a one-day event's end along", async () => {
    const { event } = await (
      await post({ kind: "practice", startDate: "2027-01-08", startTime: "20:30", endTime: "23:00", note: "自由練習" })
    ).json();

    const moved = await (await patch(event.id, { startDate: "2027-01-09", note: null })).json();
    expect(moved.event).toMatchObject({
      startDate: "2027-01-09",
      endDate: "2027-01-09",
      startTime: "20:30",
      endTime: "23:00",
      note: null,
    });

    expect((await patch(event.id, { endTime: "19:00" })).status).toBe(400);
  });

  it("PATCH / DELETE only reach this classroom's events", async () => {
    const other = await createClassroom({ name: "Other", email: "o@test.local" });
    const foreign = await prisma.scheduleEvent.create({
      data: { classroomId: other.id, kind: "party", startDate: new Date("2027-01-24"), endDate: new Date("2027-01-24") },
    });
    expect((await patch(foreign.id, { title: "hacked" })).status).toBe(404);
    expect((await del(foreign.id)).status).toBe(404);

    const { event } = await (await post({ kind: "party", startDate: "2027-01-24" })).json();
    expect((await del(event.id)).status).toBe(200);
    expect(await prisma.scheduleEvent.count()).toBe(1);
  });
});
