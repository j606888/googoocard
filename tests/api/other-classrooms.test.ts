import { beforeEach, expect, it } from "vitest";
import prisma from "@/lib/prisma";
import { getOtherClassroomsToday } from "@/service/otherClassrooms";
import { createClassroom, createLesson, createMember, resetDb } from "../factories";

const NOW = new Date("2026-12-10T04:00:00Z"); // 台北 12/10 中午
const at = (lessonId: number, iso: string) => {
  const startTime = new Date(iso);
  return prisma.lessonPeriod.create({
    data: { lessonId, startTime, endTime: new Date(startTime.getTime() + 60 * 60 * 1000) },
  });
};
beforeEach(resetDb);

it("只列別間教室、今天還沒下課的；管理員看全部，老師只看自己的", async () => {
  const here = await createClassroom({ name: "A" });
  const there = await createClassroom({ name: "Hustle", email: "h@test.local" });
  await at((await createLesson(here.id)).lesson.id, "2026-12-10T11:00:00Z");
  const zouk = (await createLesson(there.id, { name: "Zouk" })).lesson.id;
  await at(zouk, "2026-12-10T01:00:00Z"); // 早上，下課了
  await at(zouk, "2026-12-10T11:30:00Z");
  await at(zouk, "2026-12-10T16:30:00Z"); // 台北隔天
  await at((await createLesson(there.id, { name: "Salsa" })).lesson.id, "2026-12-10T13:00:00Z");

  const me = await createMember(here.id, { email: "me@test.local" });
  const membership = await prisma.membership.create({ data: { userId: me.id, classroomId: there.id, role: "teacher" } });
  expect(await getOtherClassroomsToday(me.id, here.id, NOW)).toEqual([]);

  const teacher = await prisma.teacher.create({ data: { classroomId: there.id, name: "Me", userId: me.id } });
  await prisma.lessonTeacher.create({ data: { lessonId: zouk, teacherId: teacher.id } });
  expect(await getOtherClassroomsToday(me.id, here.id, NOW)).toMatchObject([{ lessonName: "Zouk", count: 1 }]);

  await prisma.membership.update({ where: { id: membership.id }, data: { role: "admin" } });
  expect(await getOtherClassroomsToday(me.id, here.id, NOW)).toMatchObject([
    { classroomName: "Hustle", lessonName: "Zouk", count: 2, startTime: new Date("2026-12-10T11:30:00Z") },
  ]);

  await prisma.classroom.update({ where: { id: there.id }, data: { deletedAt: NOW } });
  expect(await getOtherClassroomsToday(me.id, here.id, NOW)).toEqual([]);
});
