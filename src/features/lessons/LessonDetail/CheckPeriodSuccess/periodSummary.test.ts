import { describe, expect, it } from "vitest";
import { duesOf, renewalCandidates, renewalNote } from "./periodSummary";

const who = (studentId: number, studentName: string) => ({ studentId, studentName, studentAvatarUrl: "" });

describe("renewalCandidates", () => {
  const records = [
    { ...who(1, "還很多"), cardName: "進階6堂", remainingSessions: 4 },
    { ...who(2, "剩一堂"), cardName: "進階6堂", remainingSessions: 1 },
    { ...who(3, "用完了"), cardName: "進階6堂", remainingSessions: 0 },
    { ...who(4, "付單堂"), dropIn: { id: 1, amount: 350, optionName: null, isPaid: true } },
    { ...who(5, "沒卡") },
  ];

  it("這堂扣完剩 0 或 1 堂的人，用完的排前面", () => {
    const list = renewalCandidates(records, true);
    expect(list.map((c) => c.studentName)).toEqual(["用完了", "剩一堂"]);
    expect(renewalNote(list[0])).toBe("進階6堂這堂用完了");
    expect(renewalNote(list[1])).toBe("進階6堂只剩 1 堂");
  });

  it("不是最近點名的那一堂就不列（剩餘堂數是現在的，不是當時的）", () => {
    expect(renewalCandidates(records, false)).toEqual([]);
  });
});

describe("duesOf", () => {
  it("未付的課卡、單堂、整期各一列；付清的、沒卡的不列", () => {
    const dues = duesOf([
      { ...who(1, "Mosian"), cardName: "進階單堂", studentCardId: 9, cardSerialNumber: 421, cardUnpaidAmount: 350 },
      { ...who(2, "育誠"), dropIn: { id: 7, amount: 350, optionName: null, isPaid: false } },
      { ...who(3, "小安"), dropIn: { id: 8, amount: 250, optionName: "複習價", isPaid: false } },
      { ...who(4, "整期"), enrollment: { id: 5, price: 2400, isPaid: false } },
      { ...who(5, "付清的卡"), cardName: "進階6堂", studentCardId: 10, cardSerialNumber: 1, cardUnpaidAmount: 0 },
      { ...who(6, "付清單堂"), dropIn: { id: 9, amount: 350, optionName: null, isPaid: true } },
      { ...who(7, "付清整期"), enrollment: { id: 6, price: 2400, isPaid: true } },
      { ...who(8, "沒卡") },
    ]);
    expect(dues.map((d) => [d.studentName, d.what, d.amount, d.target])).toEqual([
      ["Mosian", "進階單堂 #A0421", 350, { kind: "card", studentCardId: 9 }],
      ["育誠", "單堂付費", 350, { kind: "dropIn", chargeId: 7 }],
      ["小安", "單堂・複習價", 250, { kind: "dropIn", chargeId: 8 }],
      ["整期", "整期", 2400, { kind: "enrollment", enrollmentId: 5 }],
    ]);
  });
});
