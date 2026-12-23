import { api } from "../api";
import type { ConfirmedPayments } from "@/service/payments";

/** JSON 過來日期是字串。 */
export type ConfirmedPaymentsData = Omit<ConfirmedPayments, "items"> & {
  items: (Omit<ConfirmedPayments["items"][number], "paidAt"> & { paidAt: string })[];
};

const paymentsApi = api.injectEndpoints({
  endpoints: (builder) => ({
    /** 收款頁「已確認」：一個月收到的每一筆。任何一種確認收款都會讓它重抓。 */
    getConfirmedPayments: builder.query<ConfirmedPaymentsData, string>({
      query: (month) => `payments/confirmed?month=${month}`,
      providesTags: ["StudentCard", "Student", "AttendanceRecord"],
    }),
  }),
});

export const { useGetConfirmedPaymentsQuery } = paymentsApi;
