import { describe, expect, it } from "vitest";
import { scheduleDeviationLabel, usualSchedule, usualScheduleLabel } from "./usualSchedule";

// 本地時間（沒有時區字尾）——usualSchedule 用裝置時區讀星期和時間。
const p = (date: string, start: string, end: string) => ({
  startTime: new Date(`${date}T${start}:00`).toISOString(),
  endTime: new Date(`${date}T${end}:00`).toISOString(),
});

// 2026-11-05、12、19 是週四；11-25 是週三。
const thursdays = [
  p("2026-11-05", "19:30", "20:30"),
  p("2026-11-12", "19:30", "20:30"),
  p("2026-11-19", "19:30", "20:30"),
];

describe("usualSchedule", () => {
  it("課改了時間：以最近 4 堂為準，不是全部的多數", () => {
    const periods = [
      ...["2026-09-03", "2026-09-17", "2026-10-01", "2026-10-08", "2026-10-15", "2026-10-29"].map((d) => p(d, "20:30", "21:30")),
      ...["2026-11-12", "2026-11-19", "2026-12-03", "2026-12-10"].map((d) => p(d, "19:30", "20:30")),
    ];
    expect(usualScheduleLabel(usualSchedule(periods))).toBe("每週四 19:30–20:30");
  });

  it("取最常見的星期＋時間", () => {
    const usual = usualSchedule([...thursdays, p("2026-11-25", "20:00", "21:00")]);
    expect(usual).toEqual({ weekday: 4, start: "19:30", end: "20:30" });
    expect(usualScheduleLabel(usual)).toBe("每週四 19:30–20:30");
  });

  it("沒有時段 → null；只有一堂 → 那一堂", () => {
    expect(usualSchedule([])).toBeNull();
    expect(usualSchedule([thursdays[0]])).toEqual({ weekday: 4, start: "19:30", end: "20:30" });
  });

  it("每堂都不一樣 = 不規則 → null", () => {
    expect(
      usualSchedule([p("2026-11-02", "19:00", "20:00"), p("2026-11-04", "20:00", "21:00")])
    ).toBeNull();
  });

  it("一樣多時取最近的那一種（改時間之後新的才是平常）", () => {
    const usual = usualSchedule([
      p("2026-11-05", "19:30", "20:30"),
      p("2026-11-12", "19:30", "20:30"),
      p("2026-11-19", "20:00", "21:00"),
      p("2026-11-26", "20:00", "21:00"),
    ]);
    expect(usual).toEqual({ weekday: 4, start: "20:00", end: "21:00" });
  });
});

describe("scheduleDeviationLabel", () => {
  const usual = usualSchedule(thursdays);

  it("跟平常一樣 → null", () => {
    expect(scheduleDeviationLabel(thursdays[1], usual)).toBeNull();
  });

  it("換星期", () => {
    expect(scheduleDeviationLabel(p("2026-11-25", "20:00", "21:00"), usual)).toBe("改週三 20:00");
    expect(scheduleDeviationLabel(p("2026-11-25", "19:30", "20:30"), usual)).toBe("改週三");
  });

  it("同一天、時間不同", () => {
    expect(scheduleDeviationLabel(p("2026-11-26", "20:00", "20:30"), usual)).toBe("20:00 開始");
    expect(scheduleDeviationLabel(p("2026-11-26", "20:00", "21:30"), usual)).toBe("20:00–21:30");
    expect(scheduleDeviationLabel(p("2026-11-26", "19:30", "21:00"), usual)).toBe("21:00 下課");
  });

  it("沒有平常 → 不標", () => {
    expect(scheduleDeviationLabel(thursdays[0], null)).toBeNull();
  });
});
