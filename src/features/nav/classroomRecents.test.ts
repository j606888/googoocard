import { describe, expect, it } from "vitest";
import { splitClassrooms } from "./classroomRecents";

const rooms = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];

describe("splitClassrooms", () => {
  it("沒有任何紀錄時全部留在「其他」，順序不變", () => {
    expect(splitClassrooms(rooms, {})).toEqual({ recent: [], rest: rooms });
  });

  it("用過的排上面、越近越前，沒用過的照原順序在下面", () => {
    const { recent, rest } = splitClassrooms(rooms, { 3: 100, 1: 200 });
    expect(recent.map((c) => c.id)).toEqual([1, 3]);
    expect(rest.map((c) => c.id)).toEqual([2, 4]);
  });
});
