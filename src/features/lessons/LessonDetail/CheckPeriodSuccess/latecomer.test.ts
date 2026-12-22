import { describe, expect, it } from "vitest";
import type { CardOption, CardPreview } from "@/service/attendancePreview";
import { latecomerPayOptions } from "./latecomer";

const option = (studentCardId: number, remaining: number, over: Partial<CardOption> = {}): CardOption => ({
  studentCardId,
  cardName: "進階6堂",
  remaining,
  remainingAfter: remaining - 1,
  totalSessions: 6,
  expiredAt: null,
  serialNumber: studentCardId,
  purchasedAt: "2026-12-03T04:00:00.000Z",
  unpaidAmount: 0,
  ...over,
});
const auto = (options: CardOption[] = []): CardPreview => ({
  kind: "auto",
  studentCardId: 402,
  cardName: "進階6堂",
  remaining: 4,
  remainingAfter: 3,
  totalSessions: 6,
  serialNumber: 402,
  unpaidAmount: 0,
  options,
});
const dropIn = [{ name: "", price: 350 }];
const kinds = (pays: ReturnType<typeof latecomerPayOptions>) => pays.map((p) => p.kind);

describe("latecomerPayOptions", () => {
  it("恰好一張卡：只有那張卡（引擎會直接扣，單堂 API 不收已扣卡的出席）", () => {
    const pays = latecomerPayOptions(auto(), dropIn);
    expect(kinds(pays)).toEqual(["card"]);
    expect(pays[0]).toMatchObject({ studentCardId: 402, note: "剩 4 → 3" });
  });

  it("好幾張卡、引擎不決定：卡（照推薦順序）＋單堂，預設第一張", () => {
    const pays = latecomerPayOptions(
      { kind: "choose", count: 2, options: [option(414, 2, { unpaidAmount: 2400 }), option(402, 6)] },
      dropIn
    );
    expect(kinds(pays)).toEqual(["card", "card", "dropIn"]);
    expect(pays[0]).toMatchObject({ studentCardId: 414, note: "剩 2 → 1 · 未付 $2,400" });
  });

  it("引擎挑了一張、但還有別張能換：引擎挑的排第一，不給單堂", () => {
    const pays = latecomerPayOptions(auto([option(11, 2), option(402, 4)]), dropIn);
    expect(pays.map((p) => (p.kind === "card" ? p.studentCardId : null))).toEqual([402, 11]);
  });

  it("沒卡：單堂方案＋先記著；沒開放單堂就只有先記著", () => {
    const two = [
      { name: "原價", price: 500 },
      { name: "複習價", price: 250 },
    ];
    expect(latecomerPayOptions({ kind: "none" }, two)).toMatchObject([
      { kind: "dropIn", amount: 500, optionName: "原價" },
      { kind: "dropIn", amount: 250, optionName: "複習價" },
      { kind: "later" },
    ]);
    expect(kinds(latecomerPayOptions({ kind: "none" }, []))).toEqual(["later"]);
    expect(kinds(latecomerPayOptions(undefined, []))).toEqual(["later"]);
  });

  it("整期的人：不扣卡，只有一個選項", () => {
    const pays = latecomerPayOptions({ kind: "enrolled", index: 3, sessions: 8 }, dropIn);
    expect(pays).toEqual([{ key: "later", kind: "later", note: "整期 · 第 3 / 8 堂，不扣卡" }]);
  });
});
