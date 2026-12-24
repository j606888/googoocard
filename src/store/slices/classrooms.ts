import { api, TAG_TYPES } from "../api";
import { notifyAppClassroomChanged } from "@/lib/inApp";

// 在 iOS App 裡：「目前的教室」換了要告訴 App，它的分頁和「更多」才會跟著換。
const tellApp = async (_arg: unknown, { queryFulfilled }: { queryFulfilled: Promise<unknown> }) => {
  try {
    await queryFulfilled;
    notifyAppClassroomChanged();
  } catch {
    // 沒成功就沒換教室
  }
};

export interface Classroom {
  id: number;
  name: string;
  /** The signed-in user's role in this classroom: "owner" | "admin" | "teacher" | "assistant" (src/lib/roles.ts). */
  role: string;
}

export interface ClassroomDetail {
  id: number;
  name: string;
  counts: { students: number; lessons: number; studentCards: number };
}

/** Where to send the user after they leave or delete: null = no classrooms left. */
export interface ClassroomExitResult {
  nextClassroomId: number | null;
}

/** 我刪除過、還能還原的教室。 */
export interface ArchivedClassroom {
  id: number;
  name: string;
  deletedAt: string;
  students: number;
}

export interface CheckinKey {
  classroomName: string;
  key: string;
  url: string;
  /** The iPad kiosk page showing this QR full screen (public, no login). */
  displayUrl: string;
}

const classroomsApi = api.injectEndpoints({
  endpoints: (builder) => ({
    getClassrooms: builder.query<
      { classrooms: Classroom[]; currentClassroomId: number | null },
      void
    >({
      query: () => "classrooms",
      providesTags: ["Classroom"],
    }),
    createClassroom: builder.mutation<Classroom, { name: string }>({
      query: ({ name }) => ({
        url: "classrooms",
        method: "POST",
        body: { name },
      }),
      invalidatesTags: ["Classroom"],
      onQueryStarted: tellApp,
    }),
    getClassroom: builder.query<ClassroomDetail, { id: number }>({
      query: ({ id }) => `classrooms/${id}`,
      providesTags: ["Classroom"],
    }),
    deleteClassroom: builder.mutation<ClassroomExitResult, { id: number }>({
      query: ({ id }) => ({
        url: `classrooms/${id}`,
        method: "DELETE",
      }),
      // Everything on screen belonged to the classroom that just went away.
      invalidatesTags: TAG_TYPES,
      onQueryStarted: tellApp,
    }),
    getArchivedClassrooms: builder.query<ArchivedClassroom[], void>({
      query: () => "classrooms/archived",
      providesTags: ["Classroom"],
    }),
    restoreClassroom: builder.mutation<{ classroomId: number }, { id: number }>({
      query: ({ id }) => ({ url: `classrooms/${id}/restore`, method: "POST" }),
      invalidatesTags: TAG_TYPES,
      onQueryStarted: tellApp,
    }),
    leaveClassroom: builder.mutation<ClassroomExitResult, { id: number }>({
      query: ({ id }) => ({
        url: `classrooms/${id}/leave`,
        method: "POST",
      }),
      invalidatesTags: TAG_TYPES,
      onQueryStarted: tellApp,
    }),
    switchClassroom: builder.mutation<void, { id: string }>({
      query: ({ id }) => ({
        url: `classrooms/${id}/switch`,
        method: "POST",
      }),
      invalidatesTags: TAG_TYPES,
    }),
    getCheckinKey: builder.query<CheckinKey, void>({
      query: () => "checkin-key",
      providesTags: ["Classroom"],
    }),
    rotateCheckinKey: builder.mutation<CheckinKey, void>({
      query: () => ({
        url: "checkin-key",
        method: "POST",
      }),
      invalidatesTags: ["Classroom"],
    }),
  }),
});

export const {
  useGetClassroomsQuery,
  useGetClassroomQuery,
  useCreateClassroomMutation,
  useDeleteClassroomMutation,
  useLeaveClassroomMutation,
  useGetArchivedClassroomsQuery,
  useRestoreClassroomMutation,
  useSwitchClassroomMutation,
  useGetCheckinKeyQuery,
  useRotateCheckinKeyMutation,
} = classroomsApi;
