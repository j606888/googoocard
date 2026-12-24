import { api } from "../api";
import type { DaySettlementView, settlementReminders } from "@/service/daySettlement";

/** API 傳回來的日期都變成字串了。 */
type Wire<T> = T extends Date ? string : T extends (infer U)[] ? Wire<U>[] : T extends object ? { [K in keyof T]: Wire<T[K]> } : T;

export type DaySettlement = Wire<DaySettlementView>;
export type Slip = NonNullable<DaySettlement["slip"]>;
export type SlipHandover = DaySettlement["handovers"][number];
export type SettlementReminder = Awaited<ReturnType<typeof settlementReminders>>[number];

const settlementsApi = api.injectEndpoints({
  endpoints: (builder) => ({
    /** 一天的結算單；`date` 省略 = 最近一張還沒鎖的。點名不會讓它失效 → 畫面自己重抓。 */
    getDaySettlement: builder.query<DaySettlement, { locationId: number; date?: string }>({
      query: ({ locationId, date }) => `locations/${locationId}/settlement${date ? `?date=${date}` : ""}`,
      providesTags: ["Settlement", "StudentCard", "Lesson"],
    }),
    lockDaySettlement: builder.mutation<void, { locationId: number; date: string; payTotal: number; pays: { teacherId: number; amount: number }[] }>({
      query: ({ locationId, ...body }) => ({ url: `locations/${locationId}/settlement`, method: "POST", body }),
      invalidatesTags: ["Settlement"],
    }),
    unlockDaySettlement: builder.mutation<void, { locationId: number; date: string }>({
      query: ({ locationId, ...body }) => ({ url: `locations/${locationId}/settlement`, method: "DELETE", body }),
      invalidatesTags: ["Settlement"],
    }),
    /** 今天頁、結帳頁的入口。 */
    getSettlementReminders: builder.query<SettlementReminder[], void>({
      query: () => "settlements",
      providesTags: ["Settlement", "Lesson", "Location"],
    }),
  }),
});

export const {
  useGetDaySettlementQuery,
  useLockDaySettlementMutation,
  useUnlockDaySettlementMutation,
  useGetSettlementRemindersQuery,
} = settlementsApi;
