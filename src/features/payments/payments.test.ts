import { describe, expect, it } from "vitest";
import { holderNote, sumAmount, unpaidGroups } from "./payments";

const student = (id: number, name: string) => ({ id, name, avatarUrl: "" });
const NOW = new Date("2026-12-23T20:00:00+08:00");

describe("unpaidGroups", () => {
  const todos = {
    unpaidCards: [
      {
        id: 1,
        serialNumber: 12,
        cardName: "進階6堂",
        finalPrice: 2000,
        purchaseSource: "STAFF" as const,
        usedSessions: 1,
        totalSessions: 6,
        createdAt: "2026-12-11T19:00:00+08:00",
        student: student(1, "Carly"),
        usedIn: [],
      },
      {
        // 十天前買的，但今天才第一次拿來上課 → 今天下課要收
        id: 2,
        serialNumber: 13,
        cardName: "進階6堂",
        finalPrice: 2000,
        purchaseSource: "STUDENT" as const,
        usedSessions: 1,
        totalSessions: 6,
        createdAt: "2026-12-13T19:00:00+08:00",
        student: student(2, "李小娜"),
        usedIn: [{ lessonId: 9, lessonPeriodId: 90, startTime: "2026-12-23T19:00:00+08:00" }],
      },
    ],
    unpaidDropIns: [
      {
        id: 5,
        amount: 350,
        optionName: "學生價",
        createdAt: "2026-12-23T19:10:00+08:00",
        student: student(3, "Mosian"),
        lessonId: 9,
        lessonName: "Bachata training",
        lessonPeriodId: 90,
        lessonPeriodStartTime: "2026-12-23T19:00:00+08:00",
      },
      {
        id: 6,
        amount: 350,
        optionName: null,
        createdAt: "2026-12-17T19:10:00+08:00",
        student: student(4, "育誠"),
        lessonId: 9,
        lessonName: "Bachata training",
        lessonPeriodId: 80,
        lessonPeriodStartTime: "2026-12-17T19:00:00+08:00",
      },
    ],
    unpaidEnrollments: [
      {
        id: 7,
        price: 3200,
        sessions: 8,
        createdAt: "2026-12-01T19:00:00+08:00",
        student: student(5, "阿利"),
        lessonId: 3,
        lessonName: "Salsa LV1",
      },
    ],
  };

  it("今天的（今天買、今天被扣、今天那堂的單堂）和之前欠的分開", () => {
    const { today, earlier } = unpaidGroups(todos, NOW);
    expect(today.map((i) => i.key)).toEqual(["card-2", "dropin-5"]);
    expect(earlier.map((i) => i.key)).toEqual(["dropin-6", "card-1", "enrollment-7"]);
    expect(earlier.map((i) => i.days)).toEqual([6, 12, 22]);
    expect(sumAmount(today)).toBe(2350);
  });

  it("每筆帶好確認收款要的內容", () => {
    const { today, earlier } = unpaidGroups(todos, NOW);
    expect(today[0].what).toBe("進階6堂 · 12/13 在 LINE 買");
    expect(today[1].what).toBe("單堂・學生價 · 12/23 Bachata training");
    expect(today[1].target).toMatchObject({ dropInChargeId: 5, studentCardId: 0, finalPrice: 350 });
    expect(earlier[2].target).toMatchObject({ enrollmentId: 7, cardName: "Salsa LV1 整期", finalPrice: 3200 });
    expect(earlier[1].target).toMatchObject({ studentCardId: 1, serialNumber: 12 });
  });

  it("還沒開課的整期另外一組；提早報的從第一堂那天算欠幾天", () => {
    const row = { ...todos.unpaidEnrollments[0], firstPeriodAt: "2026-12-20T19:00:00+08:00" };
    const later = { ...row, id: 8, firstPeriodAt: "2027-01-05T19:00:00+08:00" };
    const groups = unpaidGroups({ ...todos, unpaidEnrollments: [row], upcomingEnrollments: [later] }, NOW);
    expect(groups.earlier.find((i) => i.key === "enrollment-7")?.days).toBe(3);
    expect(groups.upcoming.map((i) => i.key)).toEqual(["enrollment-8"]);
  });

  it("舊版 API 沒有單堂、整期也不會壞", () => {
    const groups = unpaidGroups({ unpaidCards: [] } as never, NOW);
    expect(groups).toEqual({ today: [], earlier: [], upcoming: [] });
  });
});

describe("holderNote", () => {
  it("現金、轉帳各幾筆；都沒記方式就只寫筆數", () => {
    expect(holderNote({ cash: 3, transfer: 0, count: 3 })).toBe("現金 3 筆");
    expect(holderNote({ cash: 2, transfer: 1, count: 3 })).toBe("現金 2 筆 · 轉帳 1 筆");
    expect(holderNote({ cash: 0, transfer: 0, count: 2 })).toBe("2 筆");
  });
});
