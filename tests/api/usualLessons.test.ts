import { describe, it, expect, beforeEach, vi } from "vitest";
import prisma from "@/lib/prisma";
import { resetDb, createClassroom, createMember, createLesson, createLocation } from "../factories";

// 攔下對 Expo 的外呼：測試絕不可真的發推播。
const expo = vi.hoisted(() => ({
  sent: [] as { to: string; title: string; body: string; data?: Record<string, unknown> }[],
}));
vi.mock("@/lib/expoPush", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/expoPush")>();
  return {
    ...actual,
    sendExpoPush: async (messages: typeof expo.sent) => {
      expo.sent.push(...messages);
      return messages.map(() => ({ status: "ok", id: "ticket" }));
    },
  };
});

import { findUsualUnopened, quickOpenLesson, sendUsualLessonReminders, usualUnopenedFor } from "@/service/usualLessons";
import { createScheduleEvent } from "@/service/scheduleEvents";
import { toTaipeiDateKey, toTaipeiTime } from "@/lib/taipei-date";

// 2026-12-20 是週日；台北 12:00。
const NOW = new Date("2026-12-20T04:00:00Z");
const MIN = 60 * 1000;

/** 台北某天 14:00–15:00。 */
const sunday = (dateKey: string, hhmm = "14:00", lengthMin = 60) => {
  const startTime = new Date(`${dateKey}T${hhmm}:00+08:00`);
  return { startTime, endTime: new Date(startTime.getTime() + lengthMin * MIN) };
};

async function ongoing(classroomId: number, name = "Body movement", extra: { locationId?: number; groupId?: number } = {}) {
  const { lesson } = await createLesson(classroomId, { name, kind: "ongoing", ...extra });
  return lesson;
}

const addPeriods = (lessonId: number, dateKeys: string[], hhmm = "14:00") =>
  Promise.all(dateKeys.map((key) => prisma.lessonPeriod.create({ data: { lessonId, ...sunday(key, hhmm) } })));

describe("findUsualUnopened", () => {
  let classroomId: number;

  beforeEach(async () => {
    await resetDb();
    expo.sent = [];
    classroomId = (await createClassroom()).id;
  });

  it("持續開課、平常週日 14:00 有上、今天沒排 → 照上次的時間列出來", async () => {
    const location = await createLocation(classroomId, { name: "台南" });
    const lesson = await ongoing(classroomId, "Body movement", { locationId: location.id });
    const [, last] = await addPeriods(lesson.id, ["2026-11-15", "2026-11-29"]);

    const [usual, ...rest] = await findUsualUnopened(classroomId, NOW);
    expect(rest).toHaveLength(0);
    expect(usual).toMatchObject({ lessonId: lesson.id, lessonName: "Body movement", lastPeriodId: last.id });
    expect(usual.location?.name).toBe("台南");
    expect(toTaipeiDateKey(usual.startTime)).toBe("2026-12-20");
    expect(toTaipeiTime(usual.startTime)).toBe("14:00");
    expect(toTaipeiTime(usual.endTime)).toBe("15:00");
  });

  it("只上過 1 次不算", async () => {
    const lesson = await ongoing(classroomId);
    await addPeriods(lesson.id, ["2026-12-13"]);
    expect(await findUsualUnopened(classroomId, NOW)).toEqual([]);
  });

  it("最近一堂超過 4 週前（停掉的課）不算", async () => {
    const lesson = await ongoing(classroomId);
    await addPeriods(lesson.id, ["2026-11-01", "2026-11-15"]);
    expect(await findUsualUnopened(classroomId, NOW)).toEqual([]);
  });

  it("別的星期幾、固定期數的課、手動結束的課都不算", async () => {
    const lesson = await ongoing(classroomId);
    await addPeriods(lesson.id, ["2026-12-05", "2026-12-12"]); // 週六
    const { lesson: fixed } = await createLesson(classroomId, { name: "Fixed", kind: "fixed" });
    await addPeriods(fixed.id, ["2026-12-06", "2026-12-13"]);
    const ended = await ongoing(classroomId, "Ended");
    await addPeriods(ended.id, ["2026-12-06", "2026-12-13"]);
    await prisma.lesson.update({ where: { id: ended.id }, data: { endedAt: NOW } });
    expect(await findUsualUnopened(classroomId, NOW)).toEqual([]);
  });

  it("今天已經排了（任何時間）不算；同課種的別期今天有排也不算", async () => {
    const lesson = await ongoing(classroomId);
    await addPeriods(lesson.id, ["2026-12-06", "2026-12-13", "2026-12-20"], "14:00");
    const group = await prisma.lessonGroup.create({ data: { name: "Salsa", classroomId } });
    const oldTerm = await ongoing(classroomId, "Salsa 舊", { groupId: group.id });
    await addPeriods(oldTerm.id, ["2026-12-06", "2026-12-13"], "15:00");
    const newTerm = await ongoing(classroomId, "Salsa 新", { groupId: group.id });
    await addPeriods(newTerm.id, ["2026-12-20"], "15:30");
    expect(await findUsualUnopened(classroomId, NOW)).toEqual([]);
  });

  it("今天有蓋到它的停課不算；別的舞種的停課不影響", async () => {
    const lesson = await ongoing(classroomId);
    await addPeriods(lesson.id, ["2026-12-06", "2026-12-13"]);
    const other = await prisma.danceStyle.create({ data: { name: "Salsa", color: "blue", classroomId } });
    await createScheduleEvent(classroomId, { kind: "closed", startDate: "2026-12-20", danceStyleId: other.id });
    expect(await findUsualUnopened(classroomId, NOW)).toHaveLength(1);

    await createScheduleEvent(classroomId, { kind: "closed", startDate: "2026-12-20", danceStyleId: lesson.danceStyleId });
    expect(await findUsualUnopened(classroomId, NOW)).toEqual([]);
  });

  it("老師、小幫手只看到自己的課；管理員看全部", async () => {
    const mine = await ongoing(classroomId, "Mine");
    await addPeriods(mine.id, ["2026-12-06", "2026-12-13"]);
    const others = await ongoing(classroomId, "Others");
    await addPeriods(others.id, ["2026-12-06", "2026-12-13"], "16:00");
    const helper = await createMember(classroomId, { email: "h@test.local", name: "VV" });
    const teacher = await prisma.teacher.create({ data: { name: "VV", classroomId, userId: helper.id } });
    await prisma.lessonAssistant.create({ data: { lessonId: mine.id, teacherId: teacher.id } });

    const forHelper = await usualUnopenedFor(classroomId, NOW, { userId: helper.id, isAdmin: false });
    expect(forHelper.map((u) => u.lessonName)).toEqual(["Mine"]);
    expect(forHelper[0]).not.toHaveProperty("staffUserIds");
    expect(forHelper[0].assistants.map((a) => a.name)).toEqual(["VV"]);
    const forAdmin = await usualUnopenedFor(classroomId, NOW, { userId: 999, isAdmin: true });
    expect(forAdmin.map((u) => u.lessonName)).toEqual(["Mine", "Others"]);
  });
});

describe("quickOpenLesson", () => {
  let classroomId: number;

  beforeEach(async () => {
    await resetDb();
    classroomId = (await createClassroom()).id;
  });

  it("只開今天：照上次的時間開一堂，回傳它的 id；再按一次不會開第二堂", async () => {
    const lesson = await ongoing(classroomId);
    const [, last] = await addPeriods(lesson.id, ["2026-12-06", "2026-12-13"]);

    const first = await quickOpenLesson(classroomId, lesson.id, { fromPeriodId: last.id, weeks: 1 }, NOW);
    expect(first.created).toBe(1);
    const opened = await prisma.lessonPeriod.findUniqueOrThrow({ where: { id: first.periodId } });
    expect(toTaipeiDateKey(opened.startTime)).toBe("2026-12-20");
    expect(toTaipeiTime(opened.startTime)).toBe("14:00");
    expect(toTaipeiTime(opened.endTime)).toBe("15:00");

    const again = await quickOpenLesson(classroomId, lesson.id, { fromPeriodId: last.id, weeks: 1 }, NOW);
    expect(again).toEqual({ periodId: first.periodId, created: 0 });
    expect(await findUsualUnopened(classroomId, NOW)).toEqual([]);
  });

  it("之後每週都開：今天加之後 3 週，碰到停課的那週跳過", async () => {
    const lesson = await ongoing(classroomId);
    const [, last] = await addPeriods(lesson.id, ["2026-12-06", "2026-12-13"]);
    await createScheduleEvent(classroomId, { kind: "closed", startDate: "2027-01-03", danceStyleId: lesson.danceStyleId });

    const { created } = await quickOpenLesson(classroomId, lesson.id, { fromPeriodId: last.id, weeks: 4 }, NOW);
    expect(created).toBe(3);
    const periods = await prisma.lessonPeriod.findMany({
      where: { lessonId: lesson.id, startTime: { gte: NOW } },
      orderBy: { startTime: "asc" },
    });
    expect(periods.map((p) => toTaipeiDateKey(p.startTime))).toEqual(["2026-12-20", "2026-12-27", "2027-01-10"]);
  });

  it("別門課的時段 → 404", async () => {
    const lesson = await ongoing(classroomId);
    const other = await ongoing(classroomId, "Other");
    const [p] = await addPeriods(other.id, ["2026-12-13"]);
    await expect(quickOpenLesson(classroomId, lesson.id, { fromPeriodId: p.id, weeks: 1 }, NOW)).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe("sendUsualLessonReminders", () => {
  beforeEach(async () => {
    await resetDb();
    expo.sent = [];
  });

  async function setup() {
    const classroomId = (await createClassroom()).id;
    const lesson = await ongoing(classroomId);
    await addPeriods(lesson.id, ["2026-12-06", "2026-12-13"]);
    const user = await createMember(classroomId, { email: "t@test.local", name: "T" });
    await prisma.pushToken.create({ data: { userId: user.id, token: "ExponentPushToken[t]", platform: "ios" } });
    const teacher = await prisma.teacher.create({ data: { name: "T", classroomId, userId: user.id } });
    await prisma.lessonTeacher.create({ data: { lessonId: lesson.id, teacherId: teacher.id } });
    // 同教室但不是這堂課的人：不該收到。
    const other = await createMember(classroomId, { email: "o@test.local", name: "O" });
    await prisma.pushToken.create({ data: { userId: other.id, token: "ExponentPushToken[o]", platform: "ios" } });
    return { classroomId, lesson };
  }

  it("開課前 1 小時那一輪才發，只發給這堂課的人", async () => {
    await setup();
    // 13:00 那一輪：14:00 的課剛好 1 小時後。
    expect(await sendUsualLessonReminders(new Date("2026-12-20T13:00:00+08:00"))).toBe(1);
    expect(expo.sent.map((m) => m.to)).toEqual(["ExponentPushToken[t]"]);
    expect(expo.sent[0].title).toBe("14:00 的 Body movement 還沒開課");
    expect(expo.sent[0].body).toBe("平常週日這時候有課。點一下照上次開一堂，學生才能簽到。");
    expect(expo.sent[0].data).toMatchObject({ type: "USUAL_LESSON_UNOPENED", path: "/today" });

    // 前一輪、後一輪都不發。
    expo.sent = [];
    expect(await sendUsualLessonReminders(new Date("2026-12-20T12:55:00+08:00"))).toBe(0);
    expect(await sendUsualLessonReminders(new Date("2026-12-20T13:05:00+08:00"))).toBe(0);
    expect(expo.sent).toEqual([]);
  });

  it("已經開了就不發", async () => {
    const { classroomId, lesson } = await setup();
    const last = await prisma.lessonPeriod.findFirstOrThrow({ where: { lessonId: lesson.id }, orderBy: { startTime: "desc" } });
    await quickOpenLesson(classroomId, lesson.id, { fromPeriodId: last.id, weeks: 1 }, NOW);
    expect(await sendUsualLessonReminders(new Date("2026-12-20T13:00:00+08:00"))).toBe(0);
  });
});
