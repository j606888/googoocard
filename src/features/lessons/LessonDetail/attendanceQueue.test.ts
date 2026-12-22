import { describe, expect, it } from "vitest";
import { formatQueue, parseQueue, queueParam, queuePosition, queueStartHref } from "./attendanceQueue";

const q = [
  { lessonId: 57, periodId: 12 },
  { lessonId: 59, periodId: 15 },
  { lessonId: 57, periodId: 19 },
];

describe("parseQueue / formatQueue", () => {
  it("課程 id:時段 id，來回一樣", () => {
    expect(parseQueue("57:12,59:15,57:19")).toEqual(q);
    expect(formatQueue(q)).toBe("57:12,59:15,57:19");
  });

  it("格式不對的、重複的時段丟掉", () => {
    expect(parseQueue("57:12,abc,12,57:-3,57:0,1.5:2,57:12,59:7,1:2:3")).toEqual([
      { lessonId: 57, periodId: 12 },
      { lessonId: 59, periodId: 7 },
    ]);
    expect(parseQueue("")).toEqual([]);
    expect(parseQueue(null)).toEqual([]);
  });
});

describe("queuePosition", () => {
  it("第幾堂、下一堂是誰", () => {
    expect(queuePosition(q, 15)).toEqual({ index: 2, total: 3, next: { lessonId: 57, periodId: 19 } });
    expect(queuePosition(q, 19)).toEqual({ index: 3, total: 3, next: null });
  });

  it("不在隊伍裡、或隊伍只有一堂 → 沒有隊伍", () => {
    expect(queuePosition(q, 99)).toBeNull();
    expect(queuePosition(q.slice(0, 1), 12)).toBeNull();
    expect(queuePosition([], 12)).toBeNull();
  });
});

describe("queueParam / queueStartHref", () => {
  it("兩堂以上才帶隊伍", () => {
    expect(queueParam(q.slice(0, 2), "?")).toBe("?queue=57:12,59:15");
    expect(queueParam(q.slice(0, 2), "&")).toBe("&queue=57:12,59:15");
    expect(queueParam(q.slice(0, 1), "?")).toBe("");
  });

  it("從第一堂的點名頁開始", () => {
    expect(queueStartHref(q)).toBe("/lessons/57/periods/12/check?queue=57:12,59:15,57:19");
    expect(queueStartHref(q.slice(0, 1))).toBe("/lessons/57/periods/12/check");
    expect(queueStartHref([])).toBeNull();
  });
});
