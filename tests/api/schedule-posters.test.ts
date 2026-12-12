import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import prisma from "@/lib/prisma";
import { resetDb, createClassroom, jsonRequest, routeParams } from "../factories";

const auth = vi.hoisted(() => ({ userId: 1, classroomId: 0 as number | undefined }));
vi.mock("@/lib/auth", () => ({
  decodeAuthToken: async () => auth,
}));
vi.mock("@/lib/line", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/line")>()),
  verifyIdToken: async (token: string) => (token ? { userId: token } : null),
}));

import { GET, PUT, DELETE } from "@/app/api/schedule-posters/[month]/route";
import { GET as getLiffSchedule } from "@/app/api/liff/schedule/route";
import { POST as signUpload } from "@/app/api/upload-signature/route";

const URL_OK = "https://res.cloudinary.com/googoo/image/upload/v1/schedule-posters/jan.jpg";
const params = (month: string) => routeParams({ month });

describe("/api/schedule-posters/[month]", () => {
  let classroomId: number;

  beforeEach(async () => {
    vi.stubEnv("CLOUDINARY_CLOUD_NAME", "googoo");
    vi.stubEnv("CLOUDINARY_API_KEY", "key");
    vi.stubEnv("CLOUDINARY_API_SECRET", "secret");
    await resetDb();
    classroomId = (await createClassroom({ name: "Googoo" })).id;
    auth.classroomId = classroomId;
  });
  afterEach(() => vi.unstubAllEnvs());

  it("PUT sets, PUT again replaces, GET reads, DELETE removes — one per month", async () => {
    expect((await (await GET(jsonRequest("GET"), params("2027-01"))).json()).poster).toBeNull();

    const first = await PUT(jsonRequest("PUT", { imageUrl: URL_OK, width: 1080, height: 1440 }), params("2027-01"));
    expect(first.status).toBe(200);
    expect((await first.json()).poster).toEqual({ month: "2027-01", imageUrl: URL_OK, width: 1080, height: 1440 });

    const replaced = URL_OK.replace("jan", "jan-v2");
    await PUT(jsonRequest("PUT", { imageUrl: replaced }), params("2027-01"));
    expect(await prisma.schedulePoster.count()).toBe(1);
    expect((await (await GET(jsonRequest("GET"), params("2027-01"))).json()).poster.imageUrl).toBe(replaced);

    expect((await DELETE(jsonRequest("DELETE"), params("2027-01"))).status).toBe(200);
    expect(await prisma.schedulePoster.count()).toBe(0);
  });

  it("only accepts our own Cloudinary poster folder, and a valid month", async () => {
    for (const imageUrl of [
      "https://evil.example.com/a.jpg",
      "https://res.cloudinary.com/someone-else/image/upload/v1/schedule-posters/a.jpg",
      "https://res.cloudinary.com/googoo/image/upload/v1/student-avatars/a.jpg",
    ]) {
      expect((await PUT(jsonRequest("PUT", { imageUrl }), params("2027-01"))).status).toBe(400);
    }
    expect((await PUT(jsonRequest("PUT", { imageUrl: URL_OK }), params("2027-13"))).status).toBe(400);
    expect(await prisma.schedulePoster.count()).toBe(0);
  });

  it("is scoped to the caller's classroom; LIFF schedule returns that month's poster", async () => {
    const other = await createClassroom({ name: "Other", email: "o@test.local" });
    await prisma.schedulePoster.create({ data: { classroomId: other.id, month: "2027-01", imageUrl: URL_OK } });
    expect((await (await GET(jsonRequest("GET"), params("2027-01"))).json()).poster).toBeNull();
    await DELETE(jsonRequest("DELETE"), params("2027-01"));
    expect(await prisma.schedulePoster.count()).toBe(1);

    await PUT(jsonRequest("PUT", { imageUrl: URL_OK, width: 1080, height: 1440 }), params("2027-01"));
    await prisma.classroom.update({ where: { id: classroomId }, data: { lineListed: true } });
    const liff = (month: string) =>
      getLiffSchedule(
        new Request(`http://test.local/api/liff/schedule?month=${month}&classroomId=${classroomId}`, {
          headers: { Authorization: "Bearer Uvisitor" },
        })
      );
    expect((await (await liff("2027-01")).json()).poster).toEqual({
      month: "2027-01",
      imageUrl: URL_OK,
      width: 1080,
      height: 1440,
    });
    expect((await (await liff("2027-02")).json()).poster).toBeNull();
  });

  it("upload-signature signs the poster folder for kind poster, the avatar one otherwise", async () => {
    const poster = await (await signUpload(jsonRequest("POST", { kind: "poster" }))).json();
    expect(poster.folder).toBe("schedule-posters");
    expect(poster.transformation).toBe("c_limit,h_2000,w_2000,q_auto");
    const avatar = await (await signUpload(new Request("http://test.local/api", { method: "POST" }))).json();
    expect(avatar.folder).toBe("student-avatars");
  });
});
