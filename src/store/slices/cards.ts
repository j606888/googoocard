import type { DanceStyleSummary } from "@/lib/danceStyles";
import { api } from "../api";

export interface Card {
  id: number;
  name: string;
  price: number;
  isPracticeCard: boolean;
  isTrial: boolean;
  danceStyleId: number | null;
  danceStyle?: DanceStyleSummary | null;
  sessions: number;
  /** 買了之後幾天內要用完；null = 不限期。 */
  validDays: number | null;
  expiredAt: Date | null;
  createdAt: string;
  purchasedCount: number;
  activeHolders: number;
  totalRevenue: number;
}

export interface CardHolder {
  id: number;
  serialNumber: number;
  studentId: number;
  createdAt: string;
  remainingSessions: number;
  totalSessions: number;
  finalPrice: number;
  isPaid: boolean;
  paidAt: string | null;
  student: { id: number; name: string; avatarUrl: string };
  purchasedBy?: { name: string } | null;
}

export interface CardDetail {
  card: {
    id: number;
    name: string;
    price: number;
    sessions: number;
    isPracticeCard: boolean;
    isTrial: boolean;
    validDays: number | null;
    danceStyleId: number | null;
    danceStyle: DanceStyleSummary | null;
    expiredAt: string | null;
    createdAt: string;
  };
  purchasedCount: number;
  activeHolderCount: number;
  totalRevenue: number;
  /** 已發出的卡依當時牌價分組（不含轉換卡），張數多的在前。 */
  issuedPrices: { price: number; count: number }[];
  holders: CardHolder[];
}

const cardsApi = api.injectEndpoints({
  endpoints: (builder) => ({
    getCards: builder.query<{ activeCards: Card[]; expiredCards: Card[] }, void>({
      query: () => "cards",
      providesTags: ["Card"],
    }),
    getCardDetail: builder.query<CardDetail, { id: number }>({
      query: ({ id }) => `cards/${id}`,
      providesTags: ["Card", "StudentCard"],
    }),
    createCard: builder.mutation<Card, { name: string; price: number; sessions: number; isPracticeCard: boolean; isTrial: boolean; danceStyleId: number | null; validDays: number | null }>({
      query: (card) => ({
        url: "cards",
        method: "POST",
        body: card,
      }),
      invalidatesTags: ["Card", "Attendance"],
    }),
    deleteCard: builder.mutation<Card, number>({
      query: (id) => ({
        url: `cards/${id}`,
        method: "DELETE",
      }),
      invalidatesTags: ["Card", "Attendance"],
    }),
    expireCard: builder.mutation<Card, number>({
      query: (id) => ({
        url: `cards/${id}/expire`,
        method: "POST",
      }),
      invalidatesTags: ["Card", "Attendance"],
    }),
    enableCard: builder.mutation<Card, number>({
      query: (id) => ({
        url: `cards/${id}/enable`,
        method: "POST",
      }),
      invalidatesTags: ["Card", "Attendance"],
    }),
    updateCard: builder.mutation<Card, { id: number; name: string; price: number; sessions: number; isPracticeCard: boolean; isTrial: boolean; danceStyleId: number | null; validDays: number | null }>({
      query: ({ id, name, price, sessions, isPracticeCard, isTrial, danceStyleId, validDays }) => ({
        url: `cards/${id}`,
        method: "PATCH",
        body: { name, price, sessions, isPracticeCard, isTrial, danceStyleId, validDays },
      }),
      invalidatesTags: ["Card", "Attendance"],
    }),
  }),
});
export const {
  useGetCardsQuery,
  useGetCardDetailQuery,
  useCreateCardMutation,
  useDeleteCardMutation,
  useExpireCardMutation,
  useEnableCardMutation,
  useUpdateCardMutation,
} = cardsApi;
