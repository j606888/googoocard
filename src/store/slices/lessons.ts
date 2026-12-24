import type { LessonDeletionCheck } from "@/service/lessonDeletion";
import type { DropInOption } from "@/lib/dropInOptions";
import type { RevenueSplit } from "@/lib/revenueSplit";
import { Student } from "./students";
import { api } from "../api";
import { Card } from "./cards";
import type { TeacherSummary } from "./teachers";
import type { DanceStyleSummary } from "@/lib/danceStyles";
import type { LocationSummary } from "@/lib/locations";
import type { CardStatus } from "@/domains/attendance/rosterInsights";
import type { DanceLevels } from "@/domains/qualification";
import type { LessonKind } from "@/lib/lessonKind";
import type { CardPreview } from "@/service/attendancePreview";

export interface Lesson {
  id: number;
  name: string;
  createdAt: string;
  updatedAt: string;
  students: Student[];
  periods: Period[];
  teachers: TeacherSummary[];
  /** 課程小幫手（整門課）——也是 Teacher，不會跟 teachers 重複。 */
  assistants: TeacherSummary[];
  danceStyleId: number;
  danceStyle: DanceStyleSummary;
  /** 1 = 初階, 2 = 中階, 3 = 進階 — see src/lib/danceLevels.ts. */
  level: number;
  status: string;
  /** "fixed" | "ongoing" — see src/lib/lessonKind.ts. */
  kind: LessonKind;
  /** Set when ended by hand; finished regardless of kind. */
  endedAt: string | null;
  /** 每次出席扣幾格課卡（外師課 = 2）。 */
  sessionsPerAttendance: number;
  /** 單堂價；null = 不開放單堂付費。 */
  dropInPrice: number | null;
  /** 單堂方案；null = 只有 dropInPrice 一個價錢。讀的時候用 lessonDropInOptions()。 */
  dropInOptions?: DropInOption[] | null;
  /** 報名整期：整期價與堂數；null = 不開放（src/lib/termEnrollment.ts）。 */
  termPrice: number | null;
  termSessions: number | null;
  /** 學生可以自己在 LINE／App 報整期。 */
  termSelfEnroll: boolean;
  /** 每堂分潤規則（src/lib/revenueSplit.ts）；沒設定是 null。讀的時候用 parseRevenueSplit()。 */
  revenueSplit?: unknown;
  cards: Card[];
  groupId: number | null;
  group: { id: number; name: string } | null;
  /** 分部 — null when not set. */
  locationId: number | null;
  location: LocationSummary | null;
}

export interface Period {
  id: number;
  lessonId: number;
  startTime: string;
  endTime: string;
  attendanceTakenAt: string | null;
}

/** Lightweight per-lesson shape returned by the list endpoint (GET /lessons). */
export interface LessonSummary {
  id: number;
  name: string;
  danceStyleId: number;
  danceStyle: DanceStyleSummary;
  level: number;
  status: string;
  kind: LessonKind;
  endedAt: string | null;
  sessionsPerAttendance: number;
  dropInPrice: number | null;
  dropInOptions?: DropInOption[] | null;
  termPrice: number | null;
  termSessions: number | null;
  termSelfEnroll: boolean;
  studentCount: number;
  teachers: TeacherSummary[];
  assistants: TeacherSummary[];
  cardIds: number[];
  groupId: number | null;
  location: LocationSummary | null;
  totalPeriods: number;
  attendedCount: number;
  /** Earliest upcoming session start (ISO), or null — informational "next class". */
  nextSessionDate: string | null;
  nextSessionEndTime: string | null;
  nextSessionPeriodId: number | null;
  /** Periods already due but not yet checked — drives the 點名 CTA / warning. */
  dueForAttendanceCount: number;
  dueForAttendancePeriodId: number | null;
  dueForAttendanceDate: string | null;
  dueForAttendanceEndTime: string | null;
  /** CTA target is an older unchecked period, not today's — show its date, not just its time. */
  dueForAttendanceIsBacklog: boolean;
  /** Start of the earliest period — with lastPeriodEnd, the lesson's 期間. */
  firstPeriodStart: string | null;
  lastPeriodStart: string | null;
  lastPeriodEnd: string | null;
}

/** One period of GET /lessons/agenda — the lessons list's 下一堂／上課中／還沒點名. */
export interface AgendaPeriod {
  id: number;
  startTime: string;
  endTime: string;
  attendanceTakenAt: string | null;
  /** 1-based position among the lesson's periods (第 N 堂). */
  number: number;
  /** Students with a record for this period — self check-ins included. */
  attendeeIds: number[];
  /** How many of those checked themselves in (LINE). */
  selfCheckInCount: number;
  /** 老師登記「預計會來」的人數。 */
  bookingCount: number;
  /** 報了整期的人數。 */
  enrolledCount: number;
  /** 體驗名單上已登記、還沒上的人數。 */
  trialCount: number;
  lesson: {
    id: number;
    name: string;
    kind: LessonKind;
    /** 課種 — null when the lesson isn't in one. */
    groupId: number | null;
    /** 第 N 期 within its 課種 (same order as `termNumbers()`); null without a 課種. */
    termNumber: number | null;
    danceStyle: DanceStyleSummary;
    /** 分部 — null when not set. */
    location: LocationSummary | null;
    teachers: TeacherSummary[];
    assistants: TeacherSummary[];
    studentCount: number;
    totalPeriods: number;
  };
}

/** GET /lessons/:id/period-stats — taken periods only. */
/** 平常有課、今天還沒開（`GET /api/lessons/usual-today`，src/service/usualLessons.ts）。 */
export interface UsualLesson {
  lessonId: number;
  lessonName: string;
  danceStyle: DanceStyleSummary;
  location: LocationSummary | null;
  teachers: TeacherSummary[];
  assistants: TeacherSummary[];
  cards: { id: number; name: string }[];
  /** 上次那堂：quick-open 照它的時間開。 */
  lastPeriodId: number;
  lastStartTime: string;
  /** 今天要開的時段。 */
  startTime: string;
  endTime: string;
}

export interface LessonPeriodStats {
  periods: {
    periodId: number;
    attendeeCount: number;
    /** 含整期攤進來的部分。 */
    revenue: number;
    /** 整期攤進這堂的收入（報整期的人 × 每堂價，來不來都算）。 */
    termRevenue: number;
    termEnrolledCount: number;
  }[];
  /** Summed before rounding, so it can differ by a dollar or two from adding up `periods`. */
  totalRevenue: number;
}

/** One session (LessonPeriod) as returned by GET /lessons/calendar. */
export interface CalendarPeriod {
  periodId: number;
  lessonId: number;
  lessonName: string;
  danceStyleId: number | null;
  danceStyle: DanceStyleSummary | null;
  lessonStatus: string;
  startTime: string;
  endTime: string;
  attendanceTaken: boolean;
  attendeeCount: number;
  teacherNames: string[];
  location: LocationSummary | null;
}

export interface GetLessonsArgs {
  tab: string;
  sort: string;
  search?: string;
  danceStyleId?: number | null;
  /** Restrict to one LessonGroup's members — omit for the unfiltered list. */
  groupId?: number | null;
  /** Restrict to one 分部. */
  locationId?: number | null;
  page?: number;
}

export interface Answer {
  studentId: number;
  createNewCard: boolean;
  selectedCardId: number | null;
  cardSessions: string;
  cardPrice: string;
}

export interface DraftLesson {
  lessonName: string;
  teacherIds: number[];
  /** 課程小幫手（Teacher ids，不能跟 teacherIds 重複）。Omitted on create = none; omitted on update = unchanged. */
  assistantIds?: number[];
  cardIds: number[];
  danceStyleId: number;
  /** 1 = 初階 (default), 2 = 中階, 3 = 進階. */
  level?: number;
  /** Omitted on create = "fixed"; omitted on update = unchanged. */
  kind?: LessonKind;
  /** 每次出席扣幾格課卡（1–3）。Omitted on create = 1; omitted on update = unchanged. */
  sessionsPerAttendance?: number;
  /** 單堂價；null = 不開放單堂付費。Omitted on update = unchanged. */
  dropInPrice?: number | null;
  /** 單堂方案（2 個以上才送）；null = 回到單一價。有送時 dropInPrice 以第一個方案為準。 */
  dropInOptions?: DropInOption[] | null;
  /** 報名整期：整期價與堂數，兩個一起送；null = 不開放整期。Omitted on update = unchanged. */
  termPrice?: number | null;
  termSessions?: number | null;
  /** 學生可以自己在 LINE／App 報整期。Omitted on create = false; omitted on update = unchanged. */
  termSelfEnroll?: boolean;
  /** LessonGroup to file this lesson under — null means 未分類 (ungrouped). */
  groupId?: number | null;
  /** 分部 — null/omitted = not set (PUT clears it when omitted). */
  locationId?: number | null;
  periods?: {
    startTime: string;
    endTime: string;
  }[];
}

export interface AttendanceRecord {
  studentId: number;
  studentName: string;
  studentAvatarUrl: string;
  cardId: number;
  cardName: string;
  remainingSessions: number;
  /** 扣卡的那一張（有 cardName 才有）：下課結帳當場收款用。`cardUnpaidAmount` 付清是 0。 */
  studentCardId?: number;
  cardSerialNumber?: number;
  cardTotalSessions?: number;
  cardUnpaidAmount?: number;
  income: number;
  uncheckedType:
    | "no_card"
    | "no_practice_card"
    | "multiple_cards"
    | "not_checked"
    | "not_qualified";
  recommendedStudentCardId?: number | null;
  reason?: "PRACTICE_PRIORITY" | null;
  source?: "TEACHER" | "STUDENT";
  /** 這筆出席建立的時間（自助簽到 = 學生簽到的時間）。 */
  checkedInAt?: string;
  /** 學生自助簽到時留給老師的話（「想報整期，下課付現」）。 */
  studentNote?: string | null;
  /** 這筆出席扣了（或綁卡時要扣）幾格。 */
  sessionsUsed: number;
  /** 報了整期（不扣卡）。有它就沒有 cardName / uncheckedType。 */
  enrollment?: { id: number; price: number; isPaid: boolean };
  /** 改付單堂（不扣卡）。有它就沒有 cardName / uncheckedType。 */
  dropIn?: {
    id: number;
    amount: number;
    /** 選的單堂方案名稱；沒名字的單一價是 null。 */
    optionName: string | null;
    isPaid: boolean;
    paymentMethod: "CASH" | "TRANSFER" | null;
  };
}

export interface UnbindAttendanceRecord {
  id: number;
  studentId: number;
  studentName: string;
  studentAvatarUrl: string;
  lessonName: string;
  lessonId: number;
  lessonPeriodId: number;
  lessonPeriodStartTime: string;
}

export interface LessonStudent {
  id: number;
  name: string;
  avatarUrl: string;
  attendances: {
    /** Join key: two periods can share a startTime, so never match on that. */
    periodId: number;
    startTime: string;
    attendanceStatus: "not_started" | "attended" | "absent";
  }[];
  /**
   * What this student can still spend **on this lesson** — not the same as the
   * classroom-wide "Needs Renewal" tag. See src/domains/attendance/rosterInsights.ts.
   */
  cardStatus: CardStatus;
  /** Ids of the dance styles the student is qualified for. */
  danceQualifications: number[];
  danceLevels: DanceLevels;
}

/** 課程頁的體驗名單（GET /api/lessons/[id]/trials）。 */
export interface TrialEntry {
  studentCardId: number;
  serialNumber: number;
  /** registered = 已登記、還沒上；attended = 這張體驗卡已用在這堂課。 */
  status: "registered" | "attended";
  student: { id: number; name: string; avatarUrl: string };
  cardName: string;
  finalPrice: number;
  isPaid: boolean;
  paymentMethod: "CASH" | "TRANSFER" | null;
  registeredAt: string;
  attendedAt: string | null;
}

export interface TrialRoster {
  trialCards: { id: number; name: string; price: number }[];
  entries: TrialEntry[];
}

export interface RegisterTrialBody {
  studentId?: number;
  newStudentName?: string;
  cardId: number;
  finalPrice?: number;
  isPaid: boolean;
  receiverUserId?: number;
  paymentMethod?: "CASH" | "TRANSFER" | null;
  paymentReference?: string | null;
}

export type TermAttendanceStatus = "present" | "leave" | "absent" | "upcoming" | "outside";

/** GET /api/lessons/[id]/enrollments——這一期頁的整期名單。 */
export interface EnrollmentRoster {
  termPrice: number | null;
  termSessions: number | null;
  /** 上一期報過、這一期還沒報的人（一鍵續報）。 */
  renewable: { student: { id: number; name: string; avatarUrl: string }; price: number }[];
  periods: { id: number; index: number; startTime: string; attendanceTaken: boolean }[];
  enrollments: {
    id: number;
    student: { id: number; name: string; avatarUrl: string };
    price: number;
    sessions: number;
    perSession: number;
    note: string | null;
    /** STUDENT = 學生自己報的。 */
    source: "TEACHER" | "STUDENT";
    isPaid: boolean;
    paymentMethod: "CASH" | "TRANSFER" | null;
    paymentReference: string | null;
    createdAt: string;
    /** 每個時段（照 periods 的順序）的狀態。 */
    statuses: TermAttendanceStatus[];
    counts: { present: number; leave: number; absent: number };
  }[];
}

export interface RegisterEnrollmentBody {
  studentId?: number;
  newStudentName?: string;
  price?: number;
  isPaid: boolean;
  receiverUserId?: number;
  paymentMethod?: "CASH" | "TRANSFER" | null;
  paymentReference?: string | null;
  note?: string | null;
}

/** 預約學生某一堂的狀態（src/service/periodBooking.ts）。`walk_in` = 沒預約但來了。 */
export type BookingStatus = "booked" | "present" | "no_show" | "walk_in" | null;

/** GET /api/lessons/[id]/bookings——課程頁「預計會來」。 */
export interface BookingRoster {
  periods: { id: number; index: number; startTime: string; attendanceTaken: boolean }[];
  students: {
    student: { id: number; name: string; avatarUrl: string };
    note: string | null;
    /** 每個時段（照 periods 的順序）的狀態。 */
    statuses: BookingStatus[];
    counts: { booked: number; present: number; noShow: number };
  }[];
}

export interface BookingWho {
  studentId?: number;
  newStudentName?: string;
  note?: string | null;
}

/** GET /api/lessons/[id]/periods/[periodId]/term——點名頁、點名完成頁用。 */
export interface PeriodTermInfo {
  offered: boolean;
  /** 這堂是第幾堂（0 起算）。 */
  periodIndex: number;
  termSessions: number | null;
  enrolled: {
    enrollmentId: number;
    student: { id: number; name: string; avatarUrl: string };
    perSession: number;
    onLeave: boolean;
    /** 學生自己在 LINE／App 請的假。 */
    leaveByStudent: boolean;
    /** 這堂已經用課卡／單堂付了：這堂收入算那邊，不算整期這一份。 */
    paidOtherwise: boolean;
    /** 整期付了沒、整期價（點名時看狀態用）。 */
    isPaid: boolean;
    price: number;
  }[];
  previousLeaves: { periodId: number; startTime: string; students: { id: number; name: string }[] } | null;
}

const lessonsApi = api.injectEndpoints({
  endpoints: (builder) => ({
    getLessons: builder.query<
      {
        lessons: LessonSummary[];
        tabsCount: { inProgress: number; finished: number };
        hasNextPage: boolean;
        availableDanceStyleIds: number[];
        availableLocationIds: number[];
      },
      GetLessonsArgs
    >({
      query: ({ tab, sort, search, danceStyleId, groupId, locationId, page }) => {
        const params = new URLSearchParams({ tab, sort });
        if (search) params.set("search", search);
        if (danceStyleId) params.set("danceStyleId", String(danceStyleId));
        if (locationId) params.set("locationId", String(locationId));
        // undefined = no group filter; null = the virtual 未分類 bucket; a
        // number = that one LessonGroup's members.
        if (groupId !== undefined) params.set("groupId", groupId === null ? "none" : String(groupId));
        if (page !== undefined) params.set("page", String(page));
        return `lessons?${params.toString()}`;
      },
      providesTags: ["Lesson"],
    }),
    getLesson: builder.query<Lesson, string | number>({
      query: (id) => `lessons/${id}`,
      providesTags: ["Lesson"],
    }),
    getLessonAgenda: builder.query<{ periods: AgendaPeriod[]; myTeacherId: number | null }, void>({
      query: () => "lessons/agenda",
      providesTags: ["Lesson", "Attendance", "AttendanceRecord"],
    }),
    /** 課程列表週曆：start = 台北時間的週日（YYYY-MM-DD）。 */
    getLessonWeek: builder.query<{ periods: AgendaPeriod[]; myTeacherId: number | null }, string>({
      query: (start) => `lessons/week?start=${start}`,
      providesTags: ["Lesson", "Attendance", "AttendanceRecord"],
    }),
    getLessonPeriodStats: builder.query<LessonPeriodStats, number>({
      query: (id) => `lessons/${id}/period-stats`,
      providesTags: ["Lesson", "Attendance", "AttendanceRecord", "StudentCard"],
    }),
    // 點名頁每列的「會扣哪張卡」。`extraStudentIds` = 名冊外、這次勾的人（排序過，快取才穩）。
    getAttendanceCardPreview: builder.query<
      Record<number, CardPreview>,
      { id: number; periodId: number; extraStudentIds: number[] }
    >({
      query: ({ id, periodId, extraStudentIds }) =>
        `lessons/${id}/periods/${periodId}/card-preview${
          extraStudentIds.length > 0 ? `?studentIds=${extraStudentIds.join(",")}` : ""
        }`,
      providesTags: ["Lesson", "Student", "StudentCard", "Attendance", "AttendanceRecord"],
    }),
    getCalendarPeriods: builder.query<
      CalendarPeriod[],
      { from: string; to: string }
    >({
      query: ({ from, to }) => `lessons/calendar?from=${from}&to=${to}`,
      providesTags: ["Lesson"],
    }),
    createLesson: builder.mutation<void, DraftLesson>({
      query: (draftLesson) => ({
        url: "lessons",
        method: "POST",
        body: draftLesson,
      }),
      invalidatesTags: ["Lesson"],
    }),
    updateLesson: builder.mutation<void, { id: number; draftLesson: DraftLesson }>({
      query: ({ id, draftLesson }) => ({
        url: `lessons/${id}`,
        method: "PUT",
        body: draftLesson,
      }),
      invalidatesTags: ["Lesson"],
    }),
    checkStudentCards: builder.query<
      { invalidStudentIds: number[] },
      { id: number; studentIds: number[] }
    >({
      query: ({ id, studentIds }) => ({
        url: `lessons/${id}/check-student-cards`,
        method: "POST",
        body: { studentIds },
      }),
      providesTags: ["StudentCard"],
    }),
    takeAttendance: builder.mutation<
      void,
      {
        id: number;
        periodId: number;
        studentIds: number[];
        leaveStudentIds?: number[];
        /** 學生 id（字串）→ 這堂指定扣的 studentCardId（點名頁「這堂用哪張卡？」）。 */
        cardChoices?: Record<string, number>;
      }
    >({
      query: ({ id, periodId, studentIds, leaveStudentIds, cardChoices }) => ({
        url: `lessons/${id}/periods/${periodId}/attendance`,
        method: "POST",
        body: { studentIds, leaveStudentIds, cardChoices },
      }),
      invalidatesTags: ["Lesson", "Student", "StudentCard", "Card", "AttendanceRecord"],
    }),
    updateAttendance: builder.mutation<
      void,
      {
        id: number;
        periodId: number;
        studentIds: number[];
        leaveStudentIds?: number[];
        /** 學生 id（字串）→ 這堂指定扣的 studentCardId（點名頁「這堂用哪張卡？」）。 */
        cardChoices?: Record<string, number>;
      }
    >({
      query: ({ id, periodId, studentIds, leaveStudentIds, cardChoices }) => ({
        url: `lessons/${id}/periods/${periodId}/attendance`,
        method: "PUT",
        body: { studentIds, leaveStudentIds, cardChoices },
      }),
      invalidatesTags: ["Lesson", "Student", "StudentCard", "Card", "AttendanceRecord"],
    }),
    getAttendance: builder.query<
      AttendanceRecord[],
      { id: number; periodId: number }
    >({
      query: ({ id, periodId }) => ({
        url: `lessons/${id}/periods/${periodId}/attendance`,
        method: "GET",
      }),
      providesTags: ["Lesson", "Attendance"],
    }),
    resetAttendance: builder.mutation<void, { id: number; periodId: number }>({
      query: ({ id, periodId }) => ({
        url: `lessons/${id}/periods/${periodId}/reset`,
        method: "POST",
      }),
      invalidatesTags: ["Lesson"],
    }),
    consumeStudentCard: builder.mutation<
      void,
      { id: number; periodId: number; studentId: number; studentCardId: number }
    >({
      query: ({ id, periodId, studentId, studentCardId }) => ({
        url: `lessons/${id}/periods/${periodId}/attendance/${studentId}/consume`,
        method: "POST",
        body: { studentCardId },
      }),
      // 學生頁的課卡跟著 getStudent（"Student"）走，扣了格數要一起刷新。
      invalidatesTags: ["Lesson", "Student", "StudentCard", "Card", "Attendance", "AttendanceRecord"],
    }),
    /** 這筆出席改付單堂（不扣卡）。`amount` 省略 = 課程單堂價。 */
    chargeDropIn: builder.mutation<
      void,
      {
        id: number;
        periodId: number;
        studentId: number;
        amount?: number;
        optionName?: string;
        isPaid: boolean;
        receiverUserId?: number;
        paymentMethod?: "CASH" | "TRANSFER" | null;
        paymentReference?: string | null;
      }
    >({
      query: ({ id, periodId, studentId, ...body }) => ({
        url: `lessons/${id}/periods/${periodId}/attendance/${studentId}/drop-in`,
        method: "POST",
        body,
      }),
      invalidatesTags: ["Lesson", "Student", "Attendance", "AttendanceRecord"],
    }),
    confirmDropInPayment: builder.mutation<
      void,
      {
        chargeId: number;
        amount?: number;
        optionName?: string;
        paymentMethod?: "CASH" | "TRANSFER";
        paymentReference?: string | null;
        /** 錢在誰手上；省略 = 確認的人。 */
        receiverUserId?: number;
      }
    >({
      query: ({ chargeId, ...body }) => ({
        url: `drop-in-charges/${chargeId}/confirm-payment`,
        method: "POST",
        body,
      }),
      invalidatesTags: ["Lesson", "Student", "Attendance", "AttendanceRecord"],
    }),
    getLessonTrials: builder.query<TrialRoster, { id: number }>({
      query: ({ id }) => `lessons/${id}/trials`,
      // 點名（Attendance）會把「已登記」變成「已上課」，買卡／刪卡也會動到名單。
      providesTags: ["Lesson", "StudentCard", "Attendance"],
    }),
    registerTrial: builder.mutation<
      { studentCardId: number; studentId: number },
      { id: number } & RegisterTrialBody
    >({
      query: ({ id, ...body }) => ({ url: `lessons/${id}/trials`, method: "POST", body }),
      invalidatesTags: ["Lesson", "Student", "StudentCard", "Card"],
    }),
    getLessonEnrollments: builder.query<EnrollmentRoster, { id: number }>({
      query: ({ id }) => `lessons/${id}/enrollments`,
      providesTags: ["Lesson", "Attendance", "AttendanceRecord"],
    }),
    getLessonBookings: builder.query<BookingRoster, { id: number }>({
      query: ({ id }) => `lessons/${id}/bookings`,
      providesTags: ["Lesson", "Attendance", "AttendanceRecord"],
    }),
    getPeriodBookings: builder.query<
      { bookings: { note: string | null; source: "TEACHER" | "STUDENT"; student: { id: number; name: string; avatarUrl: string } }[] },
      { id: number; periodId: number }
    >({
      query: ({ id, periodId }) => `lessons/${id}/periods/${periodId}/bookings`,
      providesTags: ["Lesson", "Attendance", "AttendanceRecord"],
    }),
    setStudentBookings: builder.mutation<{ studentId: number }, { id: number; periodIds: number[] } & BookingWho>({
      query: ({ id, ...body }) => ({ url: `lessons/${id}/bookings`, method: "POST", body }),
      invalidatesTags: ["Lesson", "Student", "Attendance"],
    }),
    bookPeriod: builder.mutation<{ studentId: number }, { id: number; periodId: number } & BookingWho>({
      query: ({ id, periodId, ...body }) => ({
        url: `lessons/${id}/periods/${periodId}/bookings`,
        method: "POST",
        body,
      }),
      invalidatesTags: ["Lesson", "Student", "Attendance"],
    }),
    getPeriodTerm: builder.query<PeriodTermInfo, { id: number; periodId: number }>({
      query: ({ id, periodId }) => `lessons/${id}/periods/${periodId}/term`,
      providesTags: ["Lesson", "Attendance", "AttendanceRecord"],
    }),
    /** 一鍵續報：上一期的人挑好一次登記，都還沒收錢。 */
    renewEnrollments: builder.mutation<{ count: number }, { id: number; studentIds: number[] }>({
      query: ({ id, ...body }) => ({ url: `lessons/${id}/enrollments/renew`, method: "POST", body }),
      invalidatesTags: ["Lesson", "Student", "Attendance"],
    }),
    registerEnrollment: builder.mutation<
      { enrollmentId: number; studentId: number },
      { id: number } & RegisterEnrollmentBody
    >({
      query: ({ id, ...body }) => ({ url: `lessons/${id}/enrollments`, method: "POST", body }),
      // 晚登記會把之前扣的卡退回去、單堂費刪掉（adoptEarlierAttendanceInTx）。
      invalidatesTags: ["Lesson", "Student", "StudentCard", "Attendance", "AttendanceRecord"],
    }),
    updateEnrollment: builder.mutation<
      void,
      { enrollmentId: number; price?: number; note?: string | null }
    >({
      query: ({ enrollmentId, ...body }) => ({ url: `lesson-enrollments/${enrollmentId}`, method: "PATCH", body }),
      invalidatesTags: ["Lesson", "Student", "Attendance"],
    }),
    updateRevenueSplit: builder.mutation<void, { id: number; split: RevenueSplit | null }>({
      query: ({ id, split }) => ({ url: `lessons/${id}/revenue-split`, method: "PUT", body: split }),
      invalidatesTags: ["Lesson"],
    }),
    deleteEnrollment: builder.mutation<void, { enrollmentId: number }>({
      query: ({ enrollmentId }) => ({ url: `lesson-enrollments/${enrollmentId}`, method: "DELETE" }),
      invalidatesTags: ["Lesson", "Student", "Attendance"],
    }),
    confirmEnrollmentPayment: builder.mutation<
      void,
      { enrollmentId: number; paymentMethod?: "CASH" | "TRANSFER"; paymentReference?: string | null; receiverUserId?: number }
    >({
      query: ({ enrollmentId, ...body }) => ({
        url: `lesson-enrollments/${enrollmentId}/confirm-payment`,
        method: "POST",
        body,
      }),
      invalidatesTags: ["Lesson", "Student", "Attendance"],
    }),
    getLessonStudents: builder.query<LessonStudent[], { id: number }>({
      query: ({ id }) => ({
        url: `lessons/${id}/students`,
        method: "GET",
      }),
      // "StudentCard" as well as "Lesson": the payload now carries cardStatus,
      // so buying a card (which invalidates StudentCard) has to refetch the
      // roster — otherwise the triage row that prompted the purchase stays put.
      providesTags: ["Lesson", "StudentCard"],
    }),
    createPeriod: builder.mutation<
      void,
      { id: number; startTime: string; endTime: string }
    >({
      query: ({ id, startTime, endTime }) => ({
        url: `lessons/${id}/periods`,
        method: "POST",
        body: { startTime, endTime },
      }),
      invalidatesTags: ["Lesson"],
    }),
    /** Several periods in one request (the list's "＋下一堂"); reopens an ended lesson. */
    createPeriods: builder.mutation<
      void,
      { id: number; periods: { startTime: string; endTime: string }[] }
    >({
      query: ({ id, periods }) => ({
        url: `lessons/${id}/periods`,
        method: "POST",
        body: { periods },
      }),
      invalidatesTags: ["Lesson"],
    }),
    /** 今天頁：平常有課、今天還沒開。停課也會讓它消失，所以也看 ScheduleEvent。 */
    getUsualToday: builder.query<UsualLesson[], void>({
      query: () => "lessons/usual-today",
      transformResponse: (body: { lessons: UsualLesson[] }) => body.lessons,
      providesTags: ["Lesson", "ScheduleEvent"],
    }),
    /** 照上次那堂一鍵開課；weeks 4 = 之後每週都開。回傳今天那堂的 id。 */
    quickOpenLesson: builder.mutation<
      { periodId: number; created: number },
      { id: number; fromPeriodId: number; weeks: 1 | 4 }
    >({
      query: ({ id, ...body }) => ({ url: `lessons/${id}/quick-open`, method: "POST", body }),
      invalidatesTags: ["Lesson"],
    }),
    /** End by hand (how an ongoing lesson reaches 已結束). */
    endLesson: builder.mutation<void, number>({
      query: (id) => ({ url: `lessons/${id}/end`, method: "POST" }),
      invalidatesTags: ["Lesson"],
    }),
    reopenLesson: builder.mutation<void, number>({
      query: (id) => ({ url: `lessons/${id}/end`, method: "DELETE" }),
      invalidatesTags: ["Lesson"],
    }),
    /** Re-date a period; its attendance records move with it (see the PATCH route). */
    updatePeriod: builder.mutation<
      void,
      { id: number; periodId: number; startTime: string; endTime: string }
    >({
      query: ({ id, periodId, startTime, endTime }) => ({
        url: `lessons/${id}/periods/${periodId}`,
        method: "PATCH",
        body: { startTime, endTime },
      }),
      invalidatesTags: ["Lesson"],
    }),
    deletePeriod: builder.mutation<void, { id: number; periodId: number }>({
      query: ({ id, periodId }) => ({
        url: `lessons/${id}/periods/${periodId}`,
        method: "DELETE",
      }),
      invalidatesTags: ["Lesson"],
    }),
    getUnbindAttendanceRecords: builder.query<UnbindAttendanceRecord[], void>({
      query: () => ({
        url: "attendance-records/unbind",
        method: "GET",
      }),
      providesTags: ["AttendanceRecord"],
    }),
    // 刻意不掛 tag：每次按「刪除課程」都重新問，刪掉之後也不會再去抓。
    getLessonDeletion: builder.query<LessonDeletionCheck, number>({
      query: (id) => `lessons/${id}/deletion`,
    }),
    deleteLesson: builder.mutation<void, number>({
      query: (id) => ({
        url: `lessons/${id}`,
        method: "DELETE",
      }),
      invalidatesTags: ["Lesson"],
    }),
  }),
});

export const {
  useGetUsualTodayQuery,
  useQuickOpenLessonMutation,
  useChargeDropInMutation,
  useConfirmDropInPaymentMutation,
  useCreateLessonMutation,
  useUpdateLessonMutation,
  useDeleteLessonMutation,
  useLazyGetLessonDeletionQuery,
  useGetLessonsQuery,
  useGetLessonQuery,
  useGetCalendarPeriodsQuery,
  useGetLessonAgendaQuery,
  useGetLessonPeriodStatsQuery,
  useGetAttendanceCardPreviewQuery,
  useLazyGetAttendanceQuery,
  useLazyCheckStudentCardsQuery,
  useTakeAttendanceMutation,
  useUpdateAttendanceMutation,
  useGetAttendanceQuery,
  useResetAttendanceMutation,
  useConsumeStudentCardMutation,
  useGetLessonStudentsQuery,
  useGetLessonTrialsQuery,
  useGetLessonEnrollmentsQuery,
  useGetLessonBookingsQuery,
  useGetPeriodBookingsQuery,
  useSetStudentBookingsMutation,
  useBookPeriodMutation,
  useGetPeriodTermQuery,
  useRegisterEnrollmentMutation,
  useRenewEnrollmentsMutation,
  useUpdateEnrollmentMutation,
  useDeleteEnrollmentMutation,
  useUpdateRevenueSplitMutation,
  useGetLessonWeekQuery,
  useConfirmEnrollmentPaymentMutation,
  useRegisterTrialMutation,
  useCreatePeriodMutation,
  useCreatePeriodsMutation,
  useEndLessonMutation,
  useReopenLessonMutation,
  useUpdatePeriodMutation,
  useDeletePeriodMutation,
  useGetUnbindAttendanceRecordsQuery,
} = lessonsApi;
