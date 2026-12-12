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
  }),
});

export const {
  useGetScheduleEventsQuery,
  useCreateScheduleEventMutation,
  useUpdateScheduleEventMutation,
  useDeleteScheduleEventMutation,
} = scheduleEventsApi;
