import { api } from "../api";
import type { IncomeMonth } from "@/service/incomeMonth";

const incomeApi = api.injectEndpoints({
  endpoints: (builder) => ({
    /** 收入頁一個月的全部資料。收款會讓它重抓；點名不會 → 畫面用 refetchOnMountOrArgChange。 */
    getIncomeMonth: builder.query<IncomeMonth, string>({
      query: (month) => `income/month/${month}`,
      providesTags: ["StudentCard", "Lesson", "Location"],
    }),
    /** 代收的課卡錢收到了。 */
    receiveCards: builder.mutation<{ ok: boolean }, { studentCardIds: number[]; toUserId: number }>({
      query: (body) => ({ url: "student-cards/handover", method: "POST", body }),
      invalidatesTags: ["StudentCard"],
    }),
    undoReceiveCards: builder.mutation<{ ok: boolean }, { studentCardIds: number[] }>({
      query: (body) => ({ url: "student-cards/handover", method: "DELETE", body }),
      invalidatesTags: ["StudentCard"],
    }),
  }),
});

export const { useGetIncomeMonthQuery, useReceiveCardsMutation, useUndoReceiveCardsMutation } = incomeApi;
