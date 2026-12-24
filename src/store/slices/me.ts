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
  | "CHECKOUT"
  | "NEEDS_RENEWAL"
  | "LESSON_START"
  | "ATTENDANCE_DUE"
  | "NEW_STUDENT"
  | "LESSON_ASSIGNED"
  | "ATTENDANCE_OVERDUE"
  | "USUAL_LESSON_UNOPENED";
/** 關／只收我的課／全教室（src/lib/notificationTypes.ts）。 */
export type NotificationScope = "OFF" | "MINE" | "ALL";
export interface NotificationPreferenceItem {
  type: NotificationType;
  /** 設定頁的分組標題。 */
  group: string;
  label: string;
  scope: NotificationScope;
  /** 這個身分能選的範圍：2 個 = 開關，3 個 = 關／我的課／全教室。 */
  options: NotificationScope[];
  optionHints: Partial<Record<NotificationScope, string | null>>;
  /** 沒調過時的範圍，畫面標「建議」。 */
  recommended: NotificationScope;
  /** 從關切到開時的範圍。 */
  switchOn: NotificationScope;
  example: { title: string; body: string };
  when: string;
  who: string;
  opens: string;
  /** 關掉之後在哪裡還看得到。 */
  fallback: string;
}
export interface NotificationPreferences {
  items: NotificationPreferenceItem[];
}

/** 別間教室今天還沒下課的課（今天頁那一行）。 */
export interface OtherClassroomToday {
  classroomId: number;
  classroomName: string;
  /** 接下來那一堂。 */
  startTime: string;
  lessonName: string;
  /** 今天還剩幾堂（含這一堂）。 */
  count: number;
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
    getOtherClassroomsToday: builder.query<OtherClassroomToday[], void>({
      query: () => "me/other-classrooms",
      providesTags: ["Classroom", "Membership"],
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
    resetNotificationPreferences: builder.mutation<void, void>({
      query: () => ({ url: "notification-preferences", method: "DELETE" }),
      async onQueryStarted(_, { dispatch, queryFulfilled }) {
        const patch = dispatch(
          meApi.util.updateQueryData("getNotificationPreferences", undefined, (draft) => {
            for (const item of draft.items) item.scope = item.recommended;
          })
        );
        try {
          await queryFulfilled;
        } catch {
          patch.undo();
        }
      },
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
  useGetOtherClassroomsTodayQuery,
  useLoginMutation,
  useOauthLoginMutation,
  useSignupMutation,
  useLogoutMutation,
  useDeleteAccountMutation,
  useGetNotificationPreferencesQuery,
  useUpdateNotificationPreferenceMutation,
  useResetNotificationPreferencesMutation,
} = meApi;
