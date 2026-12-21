import type { IncomeMonth } from "@/service/incomeMonth";

export type { IncomeMonth };
export type IncomeLesson = IncomeMonth["lessons"][number];
export type IncomeStudent = IncomeLesson["students"][number];
export type IncomeCard = IncomeMonth["cards"][number];

/** 誰管錢、登入的人可以替誰按「收到了」。 */
export type MoneyKeepers = Pick<IncomeMonth, "keepers" | "canReceiveFor">;

/** 課程／課卡／付老師是三本日曆，總表是整個月的表。 */
export type IncomeTab = "lesson" | "card" | "pay" | "table";
