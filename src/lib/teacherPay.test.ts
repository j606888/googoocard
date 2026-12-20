import { describe, expect, it } from "vitest";
import type { RevenueSplit } from "@/lib/revenueSplit";
import { ratioLabel, splitIncludes, teacherShare } from "./teacherPay";

// Bailamore 台南週二課的規則：Charlene、丁丁各 1/3，場地費 500，剩下歸水庫。
const tainan: RevenueSplit = {
  steps: [
    { label: "Charlene", teacherId: 19, basis: "total", num: 1, den: 3, amount: null },
    { label: "丁丁", teacherId: 18, basis: "total", num: 1, den: 3, amount: null },
    { label: "場地費", teacherId: null, basis: "fixed", num: null, den: null, amount: 500 },
  ],
  remainderLabel: "台南水庫",
};

describe("teacherShare", () => {
  it("一步 1/3：無條件捨去，寫出比例", () => {
    expect(teacherShare(2027, tainan, 19)).toEqual({ amount: 675, formulas: ["總收入 × 1/3（33%）"] });
    expect(teacherShare(2240, tainan, 18)).toEqual({ amount: 746, formulas: ["總收入 × 1/3（33%）"] });
  });

  it("規則裡沒有這個人 → null", () => {
    expect(teacherShare(2240, tainan, 7)).toBeNull();
  });

  it("同一個人好幾步：加起來，「剩下的」寫出那一步前面剩多少", () => {
    const split: RevenueSplit = {
      steps: [
        { label: "場地費", teacherId: null, basis: "fixed", num: null, den: null, amount: 400 },
        { label: "Sean", teacherId: 7, basis: "remaining", num: 1, den: 2, amount: null },
        { label: "Sean 車馬費", teacherId: 7, basis: "fixed", num: null, den: null, amount: 100 },
      ],
      remainderLabel: "水庫",
    };
    expect(teacherShare(1600, split, 7)).toEqual({
      amount: 700,
      formulas: ["剩下的 $1,200 × 1/2（50%）", "固定 $100"],
    });
  });

  it("收入不夠扣：剩下的從 0 算", () => {
    const split: RevenueSplit = {
      steps: [
        { label: "場地費", teacherId: null, basis: "fixed", num: null, den: null, amount: 500 },
        { label: "Nini", teacherId: 13, basis: "remaining", num: 1, den: 2, amount: null },
      ],
      remainderLabel: "水庫",
    };
    expect(teacherShare(300, split, 13)).toEqual({ amount: 0, formulas: ["剩下的 $0 × 1/2（50%）"] });
  });
});

describe("ratioLabel / splitIncludes", () => {
  it("百分比照寫，分數補約略百分比", () => {
    expect(ratioLabel(25, 100)).toBe("25%");
    expect(ratioLabel(1, 2)).toBe("1/2（50%）");
  });
  it("null 規則不包含任何人", () => {
    expect(splitIncludes(null, 1)).toBe(false);
    expect(splitIncludes(tainan, 18)).toBe(true);
  });
});
