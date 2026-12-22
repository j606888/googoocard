import { describe, it, expect } from "vitest";
import type { Regularity } from "@/domains/attendance/rosterInsights";
import type { CardOption, CardPreview } from "@/service/attendancePreview";
import {
  cardChoicesPayload,
  cardOptionMeta,
  cardOptionTitle,
  currentCardId,
  dueAtCheckout,
  groupAttendanceRows,
  moreRowLabel,
  pickableCardLine,
  type PayChoice,
} from "./attendanceRows";

const s = (id: number) => ({ id });
const option = (
  studentCardId: number,
  cardName: string,
  remaining = 5,
  expiredAt: string | null = null,
  over: Partial<CardOption> = {}
): CardOption => ({
  studentCardId,
  cardName,
  remaining,
  remainingAfter: remaining - 1,
  totalSessions: 8,
  expiredAt,
  serialNumber: studentCardId,
  purchasedAt: "2026-12-03T04:00:00.000Z",
  unpaidAmount: 0,
  ...over,
});
const twoCards = [option(11, "Hustle 複習 8 堂"), option(12, "Hustle 8 堂")];
const autoOf = (options: CardOption[], cardName = "Hustle 複習 8 堂"): CardPreview => ({
  kind: "auto",
  studentCardId: 11,
  cardName,
  remaining: 5,
  remainingAfter: 4,
  totalSessions: 8,
  serialNumber: 11,
  unpaidAmount: 0,
  options,
});
const auto = autoOf(twoCards);
const choose: CardPreview = { kind: "choose", count: 2, options: twoCards };
const single = autoOf([], "Hustle 8 堂");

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
    expect(groups.selfChecked).toEqual([]);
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
    expect(groups).toEqual({ selfChecked: [], booked: [], recent: [], lapsed: [], others: [] });
  });

  it("自己簽到的人不管原本在哪一組，都排到最上面那一區", () => {
    const groups = groupAttendanceRows({
      students: [s(1), s(3), s(5), s(6)],
      rosterIds: [1, 3],
      expectedIds: [6],
      enrolledIds: [],
      regularity,
      selfCheckedIds: [1, 5, 6],
    });
    expect(groups.selfChecked.map((x) => x.id)).toEqual([1, 5, 6]);
    expect(groups.booked).toEqual([]);
    expect(groups.recent).toEqual([]);
    expect(groups.lapsed.map((x) => x.id)).toEqual([3]);
    expect(groups.others).toEqual([]);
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
  it("auto：沒選就是引擎挑的那張，選了就換成選的；不同名的卡把卡名寫出來", () => {
    expect(currentCardId(auto, undefined)).toBe(11);
    expect(currentCardId(auto, 12)).toBe(12);
    expect(pickableCardLine(auto, undefined)).toBe("Hustle 複習 8 堂 #A0011 · 剩 5 → 4");
    expect(pickableCardLine(auto, 12)).toBe("Hustle 8 堂 #A0012 · 剩 5 → 4");
  });

  it("選了不在選項裡的卡（預覽更新後）就當沒選", () => {
    expect(currentCardId(auto, 99)).toBe(11);
    expect(currentCardId(choose, 99)).toBe(11);
  });

  it("choose：引擎不替老師決定時，預設第一張（剩最少的）", () => {
    expect(currentCardId(choose, undefined)).toBe(11);
    expect(currentCardId(choose, 12)).toBe(12);
  });

  it("同名的卡只靠卡號分：「用 #A0414 · 剩 4 → 3」", () => {
    const same: CardPreview = {
      kind: "choose",
      count: 2,
      options: [option(414, "進階6堂", 4), option(402, "進階6堂", 6)],
    };
    expect(pickableCardLine(same, undefined)).toBe("用 #A0414 · 剩 4 → 3");
    expect(pickableCardLine(same, 402)).toBe("用 #A0402 · 剩 6 → 5");
  });

  it("沒得選回 null（交給 rowCardLine）", () => {
    expect(pickableCardLine(single, undefined)).toBeNull();
    expect(pickableCardLine({ kind: "none" }, undefined)).toBeNull();
    expect(pickableCardLine(undefined, undefined)).toBeNull();
  });
});

describe("cardOptionTitle / cardOptionMeta", () => {
  it("卡名＋卡號；哪天買的、剩幾堂，有到期日、沒付才多寫", () => {
    expect(cardOptionTitle(option(414, "進階6堂"))).toBe("進階6堂 #A0414");
    expect(cardOptionMeta(option(1, "x", 7))).toBe("12/3 買 · 剩 7 堂");
    expect(cardOptionMeta(option(1, "x", 3, "2027-01-20T04:00:00.000Z", { unpaidAmount: 2400 }))).toBe(
      "12/3 買 · 剩 3 堂 · 1/20 到期 · 未付 $2,400"
    );
  });
});

describe("cardChoicesPayload", () => {
  const previews: Record<number, CardPreview> = { 1: auto, 2: choose, 3: single };

  it("送老師選了的；choose 沒選就送預設那張；引擎自己會挑的不送", () => {
    const choices = new Map([
      [1, 12],
      [2, 12],
      [3, 11],
      [4, 11],
    ]);
    expect(cardChoicesPayload([1, 2, 3], previews, choices)).toEqual({ "1": 12, "2": 12 });
    expect(cardChoicesPayload([1, 2], previews, new Map())).toEqual({ "2": 11 });
  });

  it("選項裡沒有的卡不送；沒勾的人不送；什麼都沒有回 undefined", () => {
    expect(cardChoicesPayload([1], previews, new Map([[1, 99]]))).toBeUndefined();
    expect(cardChoicesPayload([3], previews, new Map([[2, 12]]))).toBeUndefined();
    expect(cardChoicesPayload([1], undefined, new Map([[1, 12]]))).toBeUndefined();
  });
});

describe("dueAtCheckout", () => {
  const unpaidCard = autoOf([]);
  if (unpaidCard.kind === "auto") unpaidCard.unpaidAmount = 2400;
  const coveredUnpaid: CardPreview = {
    kind: "covered",
    cardName: "進階單堂",
    remaining: 0,
    remainingBefore: 1,
    totalSessions: 1,
    serialNumber: 421,
    unpaidAmount: 350,
  };
  const pick: CardPreview = {
    kind: "choose",
    count: 2,
    options: [option(1, "A", 2, null, { unpaidAmount: 1000 }), option(2, "A", 6)],
  };
  const previews: Record<number, CardPreview> = { 1: unpaidCard, 2: coveredUnpaid, 3: { kind: "none" }, 4: pick, 5: single };

  it("勾了的人：這堂會扣的卡還沒付的錢＋選了單堂的錢", () => {
    const pay = new Map<number, PayChoice>([[3, { kind: "dropIn", amount: 350, optionName: null }]]);
    expect(dueAtCheckout([1, 2, 3, 5], previews, new Map(), pay)).toBe(2400 + 350 + 350);
    expect(dueAtCheckout([5], previews, new Map(), pay)).toBe(0);
  });

  it("沒勾的不算；「先記著」不算；換了一張付清的卡就不算", () => {
    const later = new Map<number, PayChoice>([[3, { kind: "later" }]]);
    expect(dueAtCheckout([3], previews, new Map(), later)).toBe(0);
    expect(dueAtCheckout([4], previews, new Map(), new Map())).toBe(1000);
    expect(dueAtCheckout([4], previews, new Map([[4, 2]]), new Map())).toBe(0);
  });
});
