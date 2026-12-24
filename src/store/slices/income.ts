import { api } from "../api";
import type { IncomeMonth } from "@/service/incomeMonth";

export interface HandoverIds {
  studentCardIds?: number[];
  dropInIds?: number[];
  enrollmentIds?: number[];
}

const incomeApi = api.injectEndpoints({
  endpoints: (builder) => ({
    /** 收入頁一個月的全部資料。收款會讓它重抓；點名不會 → 畫面用 refetchOnMountOrArgChange。 */
    getIncomeMonth: builder.query<IncomeMonth, string>({
      query: (month) => `income/month/${month}`,
      providesTags: ["StudentCard", "Lesson", "Location"],
    }),
    /** 代收的錢（課卡／單堂／整期）收到了。 */
    receiveMoney: builder.mutation<{ ok: boolean }, HandoverIds & { toUserId: number; fromOtherKeeper?: boolean }>({
      query: (body) => ({ url: "student-cards/handover", method: "POST", body }),
      invalidatesTags: ["StudentCard", "Lesson", "Location", "Settlement"],
    }),
    undoReceiveMoney: builder.mutation<{ ok: boolean }, HandoverIds>({
      query: (body) => ({ url: "student-cards/handover", method: "DELETE", body }),
      invalidatesTags: ["StudentCard", "Lesson", "Location", "Settlement"],
    }),
  }),
});

export const { useGetIncomeMonthQuery, useReceiveMoneyMutation, useUndoReceiveMoneyMutation } = incomeApi;
