import { describe, it, expect } from "vitest";
import type { Regularity } from "@/domains/attendance/rosterInsights";
import type { CardOption, CardPreview } from "@/service/attendancePreview";
import {
  cardChoicesPayload,
  cardOptionMeta,
  checkedSummary,
  currentCardId,
  groupAttendanceRows,
  moreRowLabel,
  pickableCardLine,
} from "./attendanceRows";

const s = (id: number) => ({ id });
const option = (studentCardId: number, cardName: string, remaining = 5, expiredAt: string | null = null): CardOption => ({
  studentCardId,
  cardName,
  remaining,
  expiredAt,
});
const twoCards = [option(11, "Hustle 複習 8 堂"), option(12, "Hustle 8 堂")];
const auto: CardPreview = { kind: "auto", studentCardId: 11, cardName: "Hustle 複習 8 堂", remainingAfter: 4, options: twoCards };
const choose: CardPreview = { kind: "choose", count: 2, options: twoCards };
const single: CardPreview = { kind: "auto", studentCardId: 11, cardName: "Hustle 8 堂", remainingAfter: 4, options: [] };

describe("groupAttendanceRows", () => {
  const regularity = new Map<number, Regularity>([
    [1, "regular"],
    [2, "occasional"],
    [3, "lapsed"],
    [4, "lapsed"],
  ]);

  it("預計會來 → 最近常來（含偶爾來）→ 很久沒來 → 其他學生，各自維持順序", () => {
    const groups = groupAttendanceRows({
      students: [s(1), s(2), s(3), s(4), s(5), s(6)],
      rosterIds: [1, 2, 3, 4],
      expectedIds: [4, 6],
      enrolledIds: [],
      regularity,
    });
    expect(groups.booked.map((x) => x.id)).toEqual([4, 6]);
    expect(groups.recent.map((x) => x.id)).toEqual([1, 2]);
    expect(groups.lapsed.map((x) => x.id)).toEqual([3]);
    expect(groups.others.map((x) => x.id)).toEqual([5]);
  });

  it("整期的人不在任何一組（他們有自己的整期區），預約了也一樣", () => {
    const groups = groupAttendanceRows({
      students: [s(1), s(2)],
      rosterIds: [1, 2],
      expectedIds: [2],
      enrolledIds: [1, 2],
      regularity,
    });
    expect(groups).toEqual({ booked: [], recent: [], lapsed: [], others: [] });
  });

  it("名冊上卻沒有出席資料的人放「最近常來」，不藏起來", () => {
    const groups = groupAttendanceRows({
      students: [s(9)],
      rosterIds: [9],
      expectedIds: [],
      enrolledIds: [],
      regularity: new Map(),
    });
    expect(groups.recent.map((x) => x.id)).toEqual([9]);
  });
});

describe("moreRowLabel", () => {
  it("兩半都有", () => expect(moreRowLabel(4, 51)).toBe("很久沒來 4 人 · 教室其他學生 51 人"));
  it("是 0 的那半不寫", () => {
    expect(moreRowLabel(0, 51)).toBe("教室其他學生 51 人");
    expect(moreRowLabel(3, 0)).toBe("很久沒來 3 人");
  });
});

describe("currentCardId / pickableCardLine", () => {
  it("auto：沒選就是引擎挑的那張，選了就換成選的", () => {
    expect(currentCardId(auto, undefined)).toBe(11);
    expect(currentCardId(auto, 12)).toBe(12);
    expect(pickableCardLine(auto, undefined)).toBe("Hustle 複習 8 堂 · 點這裡換卡");
    expect(pickableCardLine(auto, 12)).toBe("Hustle 8 堂 · 點這裡換卡");
  });

  it("選了不在選項裡的卡（預覽更新後）就當沒選", () => {
    expect(currentCardId(auto, 99)).toBe(11);
    expect(currentCardId(choose, 99)).toBeNull();
  });

  it("choose：還沒選是「N 張卡 · 選一張」", () => {
    expect(currentCardId(choose, undefined)).toBeNull();
    expect(pickableCardLine(choose, undefined)).toBe("2 張卡 · 選一張");
    expect(pickableCardLine(choose, 12)).toBe("Hustle 8 堂 · 點這裡換卡");
  });

  it("沒得選回 null（交給 rowCardLine）", () => {
    expect(pickableCardLine(single, undefined)).toBeNull();
    expect(pickableCardLine({ kind: "none" }, undefined)).toBeNull();
    expect(pickableCardLine(undefined, undefined)).toBeNull();
  });
});

describe("cardOptionMeta", () => {
  it("有到期日才寫到期", () => {
    expect(cardOptionMeta(option(1, "x", 7))).toBe("剩 7 堂");
    expect(cardOptionMeta(option(1, "x", 3, "2027-01-20T04:00:00.000Z"))).toBe("剩 3 堂 · 1/20 到期");
  });
});

describe("cardChoicesPayload", () => {
  const previews: Record<number, CardPreview> = { 1: auto, 2: choose, 3: single };

  it("只送有勾、有得選、而且選了的人", () => {
    const choices = new Map([
      [1, 12],
      [2, 11],
      [3, 11],
      [4, 11],
    ]);
    expect(cardChoicesPayload([1, 2, 3], previews, choices)).toEqual({ "1": 12, "2": 11 });
    expect(cardChoicesPayload([2], previews, choices)).toEqual({ "2": 11 });
  });

  it("選項裡沒有的卡不送；什麼都沒有回 undefined", () => {
    expect(cardChoicesPayload([1], previews, new Map([[1, 99]]))).toBeUndefined();
    expect(cardChoicesPayload([1, 2], previews, new Map())).toBeUndefined();
    expect(cardChoicesPayload([1], undefined, new Map([[1, 12]]))).toBeUndefined();
  });
});

describe("checkedSummary", () => {
  it("沒有要收錢的", () => expect(checkedSummary(5, [])).toBe("已勾 5 人"));
  it("一個人要收錢寫名字", () => expect(checkedSummary(5, ["Winnie"])).toBe("已勾 5 人，Winnie 要收錢"));
  it("好幾個人寫人數", () => expect(checkedSummary(5, ["A", "B"])).toBe("已勾 5 人，2 人要收錢"));
});
