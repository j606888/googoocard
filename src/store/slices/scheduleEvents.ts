import { api } from "../api";
import type { ScheduleEventKind, ScheduleEventPayload } from "@/lib/scheduleEvents";

export type ScheduleEvent = ScheduleEventPayload;

/** What the form sends — dates `"YYYY-MM-DD"`, times `"HH:mm"`, null/"" = not set. */
export type ScheduleEventDraft = {
  kind: ScheduleEventKind;
  title?: string | null;
  startDate: string;
  endDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  danceStyleId?: number | null;
  locationId?: number | null;
  note?: string | null;
  url?: string | null;
};

/** A lesson period still on the calendar inside a 停課 — the teacher decides whether to delete it. */
export type ClosedConflict = {
  periodId: number;
  lessonId: number;
  lessonName: string;
  startTime: string;
  attendanceCount: number;
};

/** This month's 課表海報. */
export type SchedulePoster = { month: string; imageUrl: string; width: number | null; height: number | null };

export type SaveScheduleEventResponse = { event: ScheduleEvent; conflicts: ClosedConflict[] };

const scheduleEventsApi = api.injectEndpoints({
  endpoints: (builder) => ({
    /** Events overlapping `from`..`to` (Taipei date keys, inclusive). */
    getScheduleEvents: builder.query<ScheduleEvent[], { from: string; to: string }>({
      query: ({ from, to }) => `schedule-events?from=${from}&to=${to}`,
      transformResponse: (body: { events: ScheduleEvent[] }) => body.events,
      providesTags: ["ScheduleEvent"],
    }),
    createScheduleEvent: builder.mutation<SaveScheduleEventResponse, ScheduleEventDraft>({
      query: (body) => ({ url: "schedule-events", method: "POST", body }),
      invalidatesTags: ["ScheduleEvent"],
    }),
    updateScheduleEvent: builder.mutation<SaveScheduleEventResponse, { id: number } & Partial<ScheduleEventDraft>>({
      query: ({ id, ...body }) => ({ url: `schedule-events/${id}`, method: "PATCH", body }),
      invalidatesTags: ["ScheduleEvent"],
    }),
    deleteScheduleEvent: builder.mutation<void, number>({
      query: (id) => ({ url: `schedule-events/${id}`, method: "DELETE" }),
      invalidatesTags: ["ScheduleEvent"],
    }),
    /** `month` = `"YYYY-MM"`. */
    getSchedulePoster: builder.query<SchedulePoster | null, string>({
      query: (month) => `schedule-posters/${month}`,
      transformResponse: (body: { poster: SchedulePoster | null }) => body.poster,
      providesTags: ["SchedulePoster"],
    }),
    setSchedulePoster: builder.mutation<
      SchedulePoster,
      { month: string; imageUrl: string; width: number | null; height: number | null }
    >({
      query: ({ month, ...body }) => ({ url: `schedule-posters/${month}`, method: "PUT", body }),
      invalidatesTags: ["SchedulePoster"],
    }),
    deleteSchedulePoster: builder.mutation<void, string>({
      query: (month) => ({ url: `schedule-posters/${month}`, method: "DELETE" }),
      invalidatesTags: ["SchedulePoster"],
    }),
  }),
});

export const {
  useGetScheduleEventsQuery,
  useCreateScheduleEventMutation,
  useUpdateScheduleEventMutation,
  useDeleteScheduleEventMutation,
  useGetSchedulePosterQuery,
  useSetSchedulePosterMutation,
  useDeleteSchedulePosterMutation,
} = scheduleEventsApi;
