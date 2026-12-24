import { api } from "../api";

export interface ReminderSettings {
  renewalReminderEnabled: boolean;
  reminderCooldownDays: number;
  expiryReminderEnabled: boolean;
  expiryReminderDays: number;
}

/** 現在開會發給誰。 */
export interface ReminderRecipient {
  studentId: number;
  name: string;
  detail: string;
  channel: "app" | "line";
}

export interface ReminderOverview {
  settings: ReminderSettings;
  /** 有幾種在賣的課卡設了期限。 */
  limitedCards: number;
  renewal: ReminderRecipient[];
  expiry: ReminderRecipient[];
}

const classroomRemindersApi = api.injectEndpoints({
  endpoints: (builder) => ({
    getReminderOverview: builder.query<ReminderOverview, void>({
      query: () => "classroom-reminders",
      providesTags: ["Classroom", "StudentCard", "Card"],
    }),
    updateReminderSettings: builder.mutation<ReminderSettings, Partial<ReminderSettings>>({
      query: (body) => ({ url: "classroom-reminders", method: "PATCH", body }),
      // 開關先動，沒存成功再彈回來。
      async onQueryStarted(patch, { dispatch, queryFulfilled }) {
        const optimistic = dispatch(
          classroomRemindersApi.util.updateQueryData("getReminderOverview", undefined, (draft) => {
            Object.assign(draft.settings, patch);
          })
        );
        queryFulfilled.catch(optimistic.undo);
      },
      invalidatesTags: ["Classroom"],
    }),
  }),
});

export const { useGetReminderOverviewQuery, useUpdateReminderSettingsMutation } = classroomRemindersApi;
