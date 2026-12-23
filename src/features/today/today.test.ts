import { toTaipeiDateKey } from "@/lib/taipei-date";
import { describe, it, expect } from "vitest";
import type { AgendaPeriod } from "@/store/slices/lessons";
import type { Todos } from "@/store/slices/todos";
import {
  buildToday,
  moneyRows,
  nameList,
  periodDue,
  recentCheckIns,
  todayRole,
  weekStrip,
  countToday,
  greeting,
  heroBadge,
  prepParts,
  termProgressLabel,
  todoRows,
  usualCardTitle,
  usualCloseEvents,
  usualMeta,
} from "./today";

// 本地時間，跟畫面一樣用瀏覽器時區算「今天」。
const at = (day: number, hour: number, minute = 0) => new Date(2026, 10, day, hour, minute);
const NOW = at(26, 18, 48);

let nextId = 1;
const period = (
  start: Date,
  {
    taken = false,
    teacherIds = [1],
    assistantIds = [],
    minutes = 60,
    lesson = {},
  }: {
    taken?: boolean;
    teacherIds?: number[];
    assistantIds?: number[];
    minutes?: number;
    lesson?: Partial<AgendaPeriod["lesson"]>;
  } = {}
): AgendaPeriod => ({
  id: nextId++,
  startTime: start.toISOString(),
  endTime: new Date(start.getTime() + minutes * 60_000).toISOString(),
  attendanceTakenAt: taken ? start.toISOString() : null,
  number: 3,
  attendeeIds: [],
  selfCheckInCount: 0,
  bookingCount: 0,
  enrolledCount: 0,
  trialCount: 0,
  lesson: {
    id: 1,
    name: "Bachata LV1",
    kind: "fixed",
    groupId: 1,
    termNumber: 6,
    danceStyle: { id: 1, name: "Bachata", color: "green", abbreviation: null, hasLevels: true },
    location: null,
    teachers: teacherIds.map((id) => ({ id, name: `T${id}` })) as AgendaPeriod["lesson"]["teachers"],
    assistants: assistantIds.map((id) => ({ id, name: `T${id}` })) as AgendaPeriod["lesson"]["assistants"],
    studentCount: 8,
    totalPeriods: 6,
    ...lesson,
  },
});

describe("greeting", () => {
  it("follows the clock", () => {
    expect(greeting(at(26, 8))).toBe("早安");
    expect(greeting(at(26, 14))).toBe("午安");
    expect(greeting(at(26, 19))).toBe("晚安");
    expect(greeting(at(26, 2))).toBe("晚安");
  });
});

describe("buildToday", () => {
  it("makes today's next period the hero and lists the rest of today under it", () => {
    const next = period(at(26, 19, 30));
    const later = period(at(26, 20, 30));
    const tomorrow = period(at(27, 19, 30));
    const view = buildToday([tomorrow, later, next], NOW, 1);
    expect(view.hero?.period.id).toBe(next.id);
    expect(view.heroIsToday).toBe(true);
    expect(view.later.map((r) => r.period.id)).toEqual([later.id]);
    expect(view.overdue).toEqual([]);
  });

  it("prefers a class in session that still needs attendance over the next one", () => {
    const running = period(at(26, 18, 30));
    const next = period(at(26, 19, 30));
    const view = buildToday([next, running], NOW, 1);
    expect(view.hero?.period.id).toBe(running.id);
    expect(view.later.map((r) => r.period.id)).toEqual([next.id]);
  });

  it("keeps an in-session class whose attendance is taken in today's list, not as the hero", () => {
    const running = period(at(26, 18, 30), { taken: true });
    const next = period(at(26, 19, 30));
    const view = buildToday([running, next], NOW, 1);
    expect(view.hero?.period.id).toBe(next.id);
    expect(view.later.map((r) => r.period.id)).toEqual([running.id]);
  });

  it("never offers attendance on the hero when it is not today, and keeps past untaken periods apart", () => {
    const lastWeek = period(at(19, 19, 30));
    const nextWeek = period(at(29, 14, 0));
    const view = buildToday([nextWeek, lastWeek], NOW, 1);
    expect(view.hero?.period.id).toBe(nextWeek.id);
    expect(view.heroIsToday).toBe(false);
    expect(view.later).toEqual([]);
    expect(view.overdue.map((r) => r.period.id)).toEqual([lastWeek.id]);
  });

  it("管理員自己接下來沒課：主角改成全教室的下一堂，沒點名的仍只算自己的", () => {
    const mineOverdue = period(at(19, 19, 30));
    const othersNext = period(at(27, 19, 30), { teacherIds: [2] });
    expect(buildToday([mineOverdue, othersNext], NOW, 1).hero).toBeNull();
    const view = buildToday([mineOverdue, othersNext], NOW, 1, true);
    expect(view.hero?.period.id).toBe(othersNext.id);
    expect(view.overdue.map((r) => r.period.id)).toEqual([mineOverdue.id]);
  });

  it("shows only my lessons (taught or assisted) when I have any, otherwise the whole classroom", () => {
    const others = period(at(26, 19, 0), { teacherIds: [2] });
    const assisted = period(at(26, 20, 30), { teacherIds: [2], assistantIds: [1] });

    const mine = buildToday([others, assisted], NOW, 1);
    expect(mine.scope).toBe("mine");
    expect(mine.hero?.period.id).toBe(assisted.id);
    expect(mine.later).toEqual([]);

    const notTeaching = buildToday([others, assisted], NOW, 9);
    expect(notTeaching.scope).toBe("all");
    expect(notTeaching.hero?.period.id).toBe(others.id);

    expect(buildToday([others], NOW, null).scope).toBe("all");
  });

  it("has no hero when nothing is scheduled", () => {
    expect(buildToday([], NOW, 1)).toMatchObject({ hero: null, heroIsToday: false });
  });
});

describe("labels", () => {
  it("counts down to the start, or to the end while in session", () => {
    const [upcoming] = buildToday([period(at(26, 19, 30))], NOW, 1).later.concat(
      buildToday([period(at(26, 19, 30))], NOW, 1).hero!
    );
    expect(heroBadge(upcoming, NOW)).toBe("下一堂 · 還有 42 分鐘");

    const running = buildToday([period(at(26, 18, 30))], NOW, 1).hero!;
    expect(heroBadge(running, NOW)).toBe("上課中 · 還有 42 分鐘");

    const far = buildToday([period(at(29, 14, 0))], NOW, 1).hero!;
    expect(heroBadge(far, NOW)).toBe("下一堂 · 11/29（日）");
  });

  it("describes the term and session, dropping what the lesson doesn't have", () => {
    expect(termProgressLabel(period(at(26, 19, 30)))).toBe("第 6 期 · 第 3 / 6 堂");
    expect(
      termProgressLabel(period(at(26, 19, 30), { lesson: { kind: "ongoing", termNumber: 1 } }))
    ).toBe("第 1 期 · 第 3 堂");
    expect(
      termProgressLabel(period(at(26, 19, 30), { lesson: { termNumber: null, groupId: null } }))
    ).toBe("第 3 / 6 堂");
  });

  it("counts today's own periods, finished ones included", () => {
    expect(
      countToday(
        [at(26, 9), at(26, 19, 30), at(27, 19, 30)].map((d) => ({ startTime: d.toISOString() })),
        NOW
      )
    ).toBe(2);
  });
});

describe("todoRows", () => {
  const base = {
    unpaidCards: [],
    unpaidDropIns: [],
    unpaidEnrollments: [],
    unboundAttendance: [],
    needsRenewal: [],
    trialFollowUps: [],
    possibleDuplicates: [],
    lineSelfClaims: [],
  };
  const items = (n: number) => Array.from({ length: n }) as never[];

  it("is empty when there is nothing to do", () => {
    expect(todoRows(base)).toEqual([]);
  });

  it("gives each kind its own row — to-dos first, then the follow-ups", () => {
    expect(
      todoRows({
        ...base,
        unpaidCards: items(1),
        unpaidEnrollments: items(1),
        unboundAttendance: [{ student: { name: "家伃" } }, { student: { name: "育誠" } }] as never[],
        needsRenewal: items(9),
        trialFollowUps: items(1),
        possibleDuplicates: items(1),
      })
    ).toEqual([
      { key: "unpaid", count: 2, text: "筆未付款", tab: "urgent" },
      { key: "unbound", count: 2, text: "筆上了課沒扣卡", tab: "urgent", names: "家伃、育誠" },
      { key: "renewal", count: 9, text: "位學生已經沒卡", tab: "reminders" },
      { key: "trial", count: 1, text: "位體驗後還沒買卡", tab: "reminders" },
      { key: "duplicates", count: 1, text: "組同名學員可能重複", tab: "reminders" },
    ]);
  });
});

describe("buildToday — 全教室", () => {
  it("lists every period of today with its status, finished ones included, and all overdue ones", () => {
    const done = period(at(26, 10), { taken: true, teacherIds: [2] });
    const forgotten = period(at(26, 14), { teacherIds: [2] });
    const running = period(at(26, 18, 30), { teacherIds: [1] });
    const later = period(at(26, 20), { teacherIds: [2] });
    const yesterday = period(at(25, 20), { teacherIds: [2] });
    const tomorrow = period(at(27, 20), { teacherIds: [2] });

    const view = buildToday([later, tomorrow, running, forgotten, done, yesterday], NOW, 1);
    expect(view.allToday.map((item) => [item.period.id, item.status])).toEqual([
      [done.id, "taken"],
      [forgotten.id, "overdue"],
      [running.id, "inClass"],
      [later.id, "upcoming"],
    ]);
    // 我的課只有 running；全教室的還沒點名不分是誰的課。
    expect(view.overdue).toEqual([]);
    expect(view.allOverdue.map((row) => row.period.id)).toEqual([yesterday.id, forgotten.id]);
  });
});

describe("prepParts", () => {
  it("names only the groups that have someone, self check-ins over plain arrivals", () => {
    expect(
      prepParts({ ...period(at(26, 20)), enrolledCount: 6, bookingCount: 3, trialCount: 2, selfCheckInCount: 4 })
    ).toEqual(["整期 6", "預計會來 3", "體驗 2", "已自助簽到 4"]);
    expect(prepParts({ ...period(at(26, 20)), attendeeIds: [1, 2] })).toEqual(["已簽到 2"]);
  });

  it("falls back to the roster size when nothing is known", () => {
    expect(prepParts(period(at(26, 20)))).toEqual(["名單 8 位學生"]);
  });
});

describe("分角色主頁", () => {
  it("todayRole：負責人／管理員是 admin，小幫手是 assistant，其餘當老師", () => {
    expect(["owner", "admin", "teacher", "assistant", undefined].map(todayRole)).toEqual([
      "admin",
      "admin",
      "teacher",
      "assistant",
      "teacher",
    ]);
  });

  it("nameList：同一人只列一次，太多就寫等 N 人", () => {
    expect(nameList(["A", "B", "A"])).toBe("A、B");
    expect(nameList(["A", "B", "C", "D", "E"])).toBe("A、B、C 等 5 人");
  });

  it("moneyRows：今天要收、之前欠的各一列；沒有的那組不列", () => {
    const item = (id: number, name: string, amount: number, days: number) => ({ student: { id, name }, amount, days });
    expect(
      moneyRows({
        today: [item(1, "Mosian", 350, 0), item(2, "育誠", 350, 0)],
        earlier: [item(3, "Carly", 2000, 12), item(4, "李小娜", 2000, 16), item(4, "李小娜", 350, 3)],
      })
    ).toEqual([
      { key: "today", amount: 700, title: "今天下課要收", sub: "Mosian、育誠", action: "去收" },
      { key: "earlier", amount: 4350, title: "之前欠的 · 2 人", sub: "最久 16 天 · 李小娜", action: "看" },
    ]);
    expect(moneyRows({ today: [], earlier: [] })).toEqual([]);
  });

  it("periodDue：只算這一堂的未付（單堂、在這堂扣過的卡、這門課的整期），同一人算一個", () => {
    const student = (id: number) => ({ id, name: `S${id}`, avatarUrl: "" });
    const due = periodDue(
      {
        unpaidCards: [
          { id: 1, finalPrice: 2000, student: student(1), usedIn: [{ lessonId: 5, lessonPeriodId: 9, startTime: "" }] },
          { id: 2, finalPrice: 2000, student: student(2), usedIn: [{ lessonId: 5, lessonPeriodId: 8, startTime: "" }] },
        ] as unknown as Todos["unpaidCards"],
        unpaidDropIns: [
          { id: 3, amount: 350, student: student(3), lessonPeriodId: 9 },
          { id: 4, amount: 350, student: student(4), lessonPeriodId: 7 },
        ] as unknown as Todos["unpaidDropIns"],
        unpaidEnrollments: [
          { id: 5, price: 3200, student: student(1), lessonId: 5 },
          { id: 6, price: 3200, student: student(6), lessonId: 6 },
        ] as unknown as Todos["unpaidEnrollments"],
      },
      { id: 9, lesson: { id: 5 } }
    );
    expect(due).toEqual({ amount: 5550, people: 2 });
  });

  it("weekStrip：週日到週六每天幾堂，標出今天", () => {
    const days = weekStrip(
      [
        { startTime: "2026-12-22T19:30:00+08:00" },
        { startTime: "2026-12-22T20:30:00+08:00" },
        { startTime: "2026-12-24T19:30:00+08:00" },
        { startTime: "2026-12-27T14:00:00+08:00" }, // 下週日，不在這週
      ],
      "2026-12-20",
      "2026-12-23",
      toTaipeiDateKey
    );
    expect(days.map((d) => `${d.weekday}${d.day}:${d.count}${d.isToday ? "*" : ""}`)).toEqual([
      "日20:0",
      "一21:0",
      "二22:2",
      "三23:0*",
      "四24:1",
      "五25:0",
      "六26:0",
    ]);
  });

  it("recentCheckIns：只列自助簽到的，新的在上，寫出怎麼付和還欠多少", () => {
    const base = { studentAvatarUrl: "", source: "STUDENT" as const };
    const rows = recentCheckIns(
      [
        { ...base, studentId: 1, studentName: "Elaine", checkedInAt: "2026-12-17T20:21:00+08:00", cardName: "進階6堂", remainingSessions: 2, cardUnpaidAmount: 0 },
        { ...base, studentId: 2, studentName: "Mosian", checkedInAt: "2026-12-17T20:24:00+08:00", dropIn: { amount: 350, optionName: "進階", isPaid: false } },
        { ...base, studentId: 3, studentName: "AJ", checkedInAt: "2026-12-17T20:26:00+08:00", cardName: "進階6堂", remainingSessions: 5, cardUnpaidAmount: 2000 },
        { ...base, studentId: 4, studentName: "最早", checkedInAt: "2026-12-17T20:01:00+08:00" },
        { ...base, studentId: 5, studentName: "老師勾的", source: "TEACHER" as const, checkedInAt: "2026-12-17T20:30:00+08:00" },
      ],
      3
    );
    expect(rows.map((r) => [r.name, r.how, r.unpaid])).toEqual([
      ["AJ", "進階6堂 · 剩 5", 2000],
      ["Mosian", "選了單堂・進階", 350],
      ["Elaine", "進階6堂 · 剩 2", 0],
    ]);
  });
});

describe("usual lessons (平常有課、今天還沒開)", () => {
  const style = (id: number) => ({ id, name: `S${id}`, color: "blue", abbreviation: null, hasLevels: false });
  const usual = (name: string, styleId: number, locationId: number | null) => ({
    lessonName: name,
    startTime: new Date(2026, 11, 20, 14).toISOString(), // 週日
    lastStartTime: new Date(2026, 10, 29, 14).toISOString(),
    danceStyle: style(styleId),
    location: locationId ? { id: locationId, name: "台南" } : null,
  });

  it("標題寫星期幾、每列寫分部與上次日期", () => {
    expect(usualCardTitle([usual("Body movement", 1, 1)])).toBe("平常週日有課，今天還沒開");
    expect(usualMeta(usual("Body movement", 1, 1))).toBe("台南 · 上次 11/29");
    expect(usualMeta(usual("Body movement", 1, null))).toBe("上次 11/29");
  });

  it("今天不上課：同舞種＋分部併成一筆停課，標題寫課名", () => {
    const events = usualCloseEvents([usual("A", 1, 1), usual("B", 2, 1), usual("C", 1, 1)]);
    expect(events).toEqual([
      { kind: "closed", startDate: "2026-12-20", danceStyleId: 1, locationId: 1, title: "A、C 停課" },
      { kind: "closed", startDate: "2026-12-20", danceStyleId: 2, locationId: 1, title: "B 停課" },
    ]);
  });
});
