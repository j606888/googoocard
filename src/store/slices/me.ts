import { api, TAG_TYPES } from "../api";
import type { DanceStyleSummary } from "@/lib/danceStyles";
import type { TeacherSummary } from "./teachers";

export interface Me {
  id: number;
  name: string;
  email: string;
}

/** One period of GET /me/lessons — 我接下來的課. */
export interface MyPeriod {
  id: number;
  startTime: string;
  endTime: string;
  attendanceTakenAt: string | null;
  /** Records so far — self check-ins before attendance is taken. */
  attendanceCount: number;
  lesson: {
    id: number;
    name: string;
    level: number;
    danceStyle: DanceStyleSummary;
    location: { id: number; name: string } | null;
    teachers: TeacherSummary[];
    assistants: TeacherSummary[];
  };
}

export interface MyLessons {
  /** The Teacher row you're linked to here; null = nothing to show. */
  teacher: TeacherSummary | null;
  periods: MyPeriod[];
}

export type NotificationType =
  | "UNPAID_CARD"
  | "NEEDS_RENEWAL"
  | "UNBOUND_ATTENDANCE"
  | "LESSON_START"
  | "ATTENDANCE_DUE"
  | "NEW_STUDENT"
  | "LESSON_ASSIGNED"
  | "ATTENDANCE_OVERDUE";
/** 關／只收我的課／全教室（src/lib/notificationTypes.ts）。 */
export type NotificationScope = "OFF" | "MINE" | "ALL";
export interface NotificationPreferenceItem {
  type: NotificationType;
  label: string;
  hint: string;
  scope: NotificationScope;
  /** 這個身分能選的範圍：2 個 = 開關，3 個 = 關／我的課／全教室。 */
  options: NotificationScope[];
}
export interface NotificationPreferences {
  items: NotificationPreferenceItem[];
}

const meApi = api.injectEndpoints({
  endpoints: (builder) => ({
    getMe: builder.query<Me, void>({
      query: () => "me",
    }),
    getMyLessons: builder.query<MyLessons, void>({
      query: () => "me/lessons",
      providesTags: ["Lesson", "Teacher", "Membership", "Attendance", "AttendanceRecord"],
    }),
    login: builder.mutation<
      void,
      { email: string; password: string; token?: string }
    >({
      query: ({ email, password, token }) => ({
        url: "login",
        method: "POST",
        body: { email, password, token },
      }),
      invalidatesTags: TAG_TYPES,
    }),
    // Google／Apple 登入（也會順便註冊）。`name` 只有 Apple 第一次授權時拿得到
    oauthLogin: builder.mutation<
      void,
      { provider: "google" | "apple"; idToken: string; name?: string; code?: string; token?: string }
    >({
      query: (body) => ({ url: "auth/oauth", method: "POST", body }),
      invalidatesTags: TAG_TYPES,
    }),
    signup: builder.mutation<
      void,
      { name: string; email: string; password: string; token?: string }
    >({
      query: ({ name, email, password, token }) => ({
        url: "signup",
        method: "POST",
        body: { name, email, password, token },
      }),
      invalidatesTags: TAG_TYPES,
    }),
    // 409 OWNS_CLASSROOMS (with `classrooms`) while the user still owns a live
    // classroom — the account page shows which ones to hand over first.
    deleteAccount: builder.mutation<void, void>({
      query: () => ({
        url: "me",
        method: "DELETE",
      }),
    }),
    getNotificationPreferences: builder.query<NotificationPreferences, void>({
      query: () => "notification-preferences?v=2",
      providesTags: ["Classroom"],
    }),
    updateNotificationPreference: builder.mutation<
      void,
      { type: NotificationType; scope: NotificationScope }
    >({
      query: (body) => ({
        url: "notification-preferences",
        method: "PUT",
        body,
      }),
      // Optimistic: a switch that lags behind the tap feels broken.
      async onQueryStarted({ type, scope }, { dispatch, queryFulfilled }) {
        const patch = dispatch(
          meApi.util.updateQueryData("getNotificationPreferences", undefined, (draft) => {
            const item = draft.items.find((i) => i.type === type);
            if (item) item.scope = scope;
          })
        );
        try {
          await queryFulfilled;
        } catch {
          patch.undo();
        }
      },
    }),
    logout: builder.mutation<void, void>({
      query: () => ({
        url: "logout",
        method: "POST",
      }),
      invalidatesTags: TAG_TYPES,
    }),
  }),
});

export const {
  useGetMeQuery,
  useGetMyLessonsQuery,
  useLoginMutation,
  useOauthLoginMutation,
  useSignupMutation,
  useLogoutMutation,
  useDeleteAccountMutation,
  useGetNotificationPreferencesQuery,
  useUpdateNotificationPreferenceMutation,
} = meApi;
