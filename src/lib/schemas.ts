import { MAX_VALID_DAYS } from "@/lib/cardValidity";
import { z } from "zod";
import { NotificationScope, NotificationType, PaymentMethod } from "@prisma/client";
import { ABBREVIATION_MAX, isDanceStyleColor } from "@/lib/danceStyles";
import { isExpoPushToken } from "@/lib/expoPush";
import { ASSIGNABLE_ROLES } from "@/lib/roles";
import { TEACHER_COLORS, TEACHER_KINDS } from "@/lib/teachers";
import { MAX_EVENT_DAYS, SCHEDULE_EVENT_KINDS } from "@/lib/scheduleEvents";

/**
 * Request schemas for the routes with money or card-balance semantics.
 *
 * These are the ones where a bad value does lasting damage: a negative price or
 * a string where a number belongs lands in `StudentCard` and silently skews
 * revenue for as long as the card exists. Routes without that exposure are
 * being migrated as they're touched — see docs/roadmap.md P1-2.
 */

/** A positive integer that arrives as either a number or a numeric string. */
export const positiveInt = z.coerce.number().int().positive();

/** Money in whole NTD. Zero is allowed — comped and 100%-discounted cards exist. */
export const money = z.coerce.number().int().min(0);

/** Card sessions. Upper bound is a typo guard, not a business rule. */
export const sessions = z.coerce.number().int().min(1).max(1000);

export const buyStudentCardSchema = z.object({
  cardId: positiveInt,
  sessions,
  // The teacher can discount at the point of sale, so this is NOT required to
  // equal the card's list price — but it must still be a sane amount.
  price: money,
  lessonId: positiveInt.optional(),
  isPaid: z.boolean().optional().default(true),
  // 當場收款時怎麼付的（同確認收款）。選填：只送 isPaid 的舊版 App 照常可買；
  // isPaid:false 時兩者都忽略。末五碼只對轉帳有意義，路由會丟掉現金帶來的。
  paymentMethod: z.enum(PaymentMethod).nullish(),
  paymentReference: z.string().trim().max(20).nullish(),
  receiverUserId: positiveInt.optional(),
  // 卡片備註（學生看不到），跟事後 PATCH 改的是同一欄；空白 = 不填。
  note: z.string().max(500).nullish(),
});

/**
 * 確認收款（POST .../confirm-payment）。全部選填：舊版 App 不帶 body 也能確認。
 * `receiverUserId` = 收款人（錢現在在誰手上），預設是確認的人；必須是本教室成員。
 */
export const confirmPaymentSchema = z.object({
  paymentMethod: z.enum(PaymentMethod).optional(),
  paymentReference: z.string().trim().max(20).nullish(),
  receiverUserId: positiveInt.optional(),
});

/** 單堂費確認收款：多一個 `amount`，收的時候才打折（學生在 LINE 自己選單堂時記的是牌價）。 */
export const confirmDropInPaymentSchema = confirmPaymentSchema.extend({
  amount: money.optional(),
  /** 收款時改方案（學生選錯了）；省略 = 不動。 */
  optionName: z.string().trim().max(20).optional(),
});

/**
 * 一筆出席改付單堂（POST .../attendance/[studentId]/drop-in）。`amount` 省略 =
 * 課程的單堂價；老師可以當場打折（同 buyStudentCardSchema 的 price）。
 * `isPaid:false` = 下課再付，收款欄位一律忽略。
 */
export const chargeDropInSchema = z.object({
  amount: money.optional(),
  /** 單堂方案名稱；省略 = 課程的第一個（預設）方案。 */
  optionName: z.string().trim().max(20).optional(),
  isPaid: z.boolean(),
  paymentMethod: z.enum(PaymentMethod).nullish(),
  paymentReference: z.string().trim().max(20).nullish(),
  receiverUserId: positiveInt.optional(),
});

/**
 * 登記體驗課（POST /api/lessons/[id]/trials）：選既有學生（`studentId`）或
 * 直接打名字建新學生（`newStudentName`），二擇一。`finalPrice` 省略 = 依
 * 新舊生帶預設價（src/lib/trialPrice.ts）；$0 一律視為已付。
 */
export const registerTrialSchema = z
  .object({
    studentId: positiveInt.optional(),
    newStudentName: z.string().trim().min(1).max(50).optional(),
    cardId: positiveInt,
    finalPrice: money.optional(),
    isPaid: z.boolean(),
    receiverUserId: positiveInt.optional(),
    paymentMethod: z.enum(PaymentMethod).nullish(),
    paymentReference: z.string().trim().max(20).nullish(),
  })
  .refine((data) => (data.studentId === undefined) !== (data.newStudentName === undefined), {
    message: "Pass exactly one of studentId / newStudentName",
    path: ["studentId"],
  });

/**
 * 登記整期（POST /api/lessons/[id]/enrollments）：選既有學生或直接打名字（二擇一）。
 * `price` 省略 = 課程的整期價；可以個別改（舊生半價）。堂數一律 = 課程的（報了就是整期）。
 */
export const registerEnrollmentSchema = z
  .object({
    studentId: positiveInt.optional(),
    newStudentName: z.string().trim().min(1).max(50).optional(),
    price: money.optional(),
    isPaid: z.boolean(),
    receiverUserId: positiveInt.optional(),
    paymentMethod: z.enum(PaymentMethod).nullish(),
    paymentReference: z.string().trim().max(20).nullish(),
    note: z.string().trim().max(200).nullish(),
  })
  .refine((data) => (data.studentId === undefined) !== (data.newStudentName === undefined), {
    message: "Pass exactly one of studentId / newStudentName",
    path: ["studentId"],
  });

/** 改一筆整期報名的價錢／備註（PATCH /api/lesson-enrollments/[id]）。改價會記一筆動態。 */
export const updateEnrollmentSchema = z.object({
  price: money.optional(),
  note: z.string().trim().max(200).nullish(),
});

/**
 * 預計會來（PeriodBooking）：選既有學生或直接打名字（二擇一）。
 * 課程頁的登記／修改帶 `periodIds`（還沒點名的堂改成剛好這些；空陣列 = 取消他還沒上的預約）；
 * 點名頁的「＋ 預計會來」只登記那一堂，不帶 `periodIds`。
 */
const bookingWho = {
  studentId: positiveInt.optional(),
  newStudentName: z.string().trim().min(1).max(50).optional(),
  note: z.string().trim().max(200).nullish(),
};
const exactlyOneWho = (data: { studentId?: number; newStudentName?: string }) =>
  (data.studentId === undefined) !== (data.newStudentName === undefined);
export const setBookingsSchema = z
  .object({ ...bookingWho, periodIds: z.array(positiveInt).max(60) })
  .refine(exactlyOneWho, { message: "Pass exactly one of studentId / newStudentName", path: ["studentId"] });
export const bookPeriodSchema = z
  .object(bookingWho)
  .refine(exactlyOneWho, { message: "Pass exactly one of studentId / newStudentName", path: ["studentId"] });

/** 點名送出：出席的人，加上（選填）整期學生裡請假的人。省略 leaveStudentIds = 請假不動。 */
export const takeAttendanceSchema = z.object({
  studentIds: z.array(positiveInt),
  leaveStudentIds: z.array(positiveInt).optional(),
  /** studentId（字串 key）→ 這堂指定扣的 studentCardId。 */
  cardChoices: z.record(z.string().regex(/^\d+$/), positiveInt).optional(),
});

export const convertStudentCardSchema = z.object({
  targetCardId: positiveInt,
  // Omitted means "the residual value converted at the target card's price,
  // rounded" (src/domains/cardConversion); the route resolves that.
  sessions: sessions.optional(),
  note: z.string().max(500).nullish(),
});

/**
 * 課卡合併：同一位學生的幾張卡剩下的堂數併成一張新卡（src/service/studentCardConversion.ts）。
 * 新卡的卡種只能是其中一張舊卡的卡種。
 */
export const mergeStudentCardsSchema = z.object({
  studentCardIds: z.array(positiveInt).min(2).max(10),
  targetCardId: positiveInt,
  note: z.string().max(500).nullish(),
});

/** 課卡轉讓：剩餘堂數整批給同教室的另一位學生（src/service/studentCardTransfer.ts）。 */
export const transferStudentCardSchema = z.object({
  toStudentId: positiveInt,
  note: z.string().max(500).nullish(),
});

/**
 * A lesson period's time slot (PATCH .../periods/[periodId]).
 *
 * Re-dating a period exists because of docs/roadmap.md P2-2: a class that was
 * rained off but never re-dated dragged two weeks of attendance onto the wrong
 * days, and without this the only fix was delete-and-recreate, which throws the
 * period's attendance away.
 */
export const periodTimesSchema = z
  .object({
    startTime: z.coerce.date(),
    endTime: z.coerce.date(),
  })
  .refine((data) => data.endTime > data.startTime, {
    path: ["endTime"],
    message: "結束時間必須晚於開始時間",
  });

export const studentCardNoteSchema = z.object({
  note: z.string().max(500, "備註不能超過 500 字").nullable(),
});

export const cardSchema = z
  .object({
    name: z.string().trim().min(1, "請輸入卡片名稱").max(100),
    price: money,
    sessions,
    isPracticeCard: z.boolean().optional().default(false),
    // 體驗課卡：老師在課程頁登記體驗時用，舊生預設 $0（src/lib/trialPrice.ts）。
    isTrial: z.boolean().optional().default(false),
    danceStyleId: positiveInt.nullish(),
    // 買了之後幾天內要用完（src/lib/cardValidity.ts）；null = 不限期，省略 = 不動（新卡 = 不限期）。
    validDays: z.number().int().min(1).max(MAX_VALID_DAYS).nullish(),
  })
  // Mirrors the rule in docs/architecture.md: a practice card's dance type is
  // what decides who may buy and use it, so it can't be left blank. Living in
  // the schema keeps POST /api/cards and PATCH /api/cards/[id] from drifting.
  //
  // `params.apiCode` makes the response answer with the documented error string
  // instead of the generic validation shape — see errorResponse in apiRoute.ts.
  .superRefine((data, ctx) => {
    if (data.isPracticeCard && !data.danceStyleId) {
      ctx.addIssue({
        code: "custom",
        message: "PRACTICE_CARD_REQUIRES_DANCE_TYPE",
        params: { apiCode: "PRACTICE_CARD_REQUIRES_DANCE_TYPE" },
        path: ["danceStyleId"],
      });
    }
  });

/** 教室設定 → 學生提醒（PATCH /api/classroom-reminders）。 */
export const reminderSettingsSchema = z.object({
  renewalReminderEnabled: z.boolean().optional(),
  reminderCooldownDays: z.number().int().min(1).max(90).optional(),
  expiryReminderEnabled: z.boolean().optional(),
  expiryReminderDays: z.number().int().min(1).max(60).optional(),
});

/** 改一張學生課卡的期限；null = 不限期。 */
export const cardValiditySchema = z.object({
  validUntil: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/).nullable(),
});

/** Classroom name. Trimmed so a whitespace-only name can't slip through. */
export const createClassroomSchema = z.object({
  name: z.string().trim().min(1).max(100),
});

const danceStyleName = z.string().trim().min(1, "請輸入舞種名稱").max(30);
const danceStyleColor = z
  .string()
  .trim()
  .toLowerCase()
  .refine(isDanceStyleColor, "顏色格式不對");
/** Blank clears it (the name's first two characters are shown instead). */
const danceStyleAbbreviation = z
  .string()
  .trim()
  .refine((v) => Array.from(v).length <= ABBREVIATION_MAX, `縮寫最多 ${ABBREVIATION_MAX} 個字`)
  .transform((v) => v || null);

export const createDanceStyleSchema = z.object({
  name: danceStyleName,
  color: danceStyleColor,
  abbreviation: danceStyleAbbreviation.optional(),
  hasLevels: z.boolean().optional().default(false),
});

/** The classroom's full style list in its new order — archived styles included,
 * so every `sortOrder` is rewritten in one go and no two styles tie. */
export const reorderDanceStylesSchema = z.object({
  ids: z.array(positiveInt).min(1),
});

/** Every field optional: rename, recolour, toggle levels, reorder, archive/restore. */
export const updateDanceStyleSchema = z.object({
  name: danceStyleName.optional(),
  color: danceStyleColor.optional(),
  abbreviation: danceStyleAbbreviation.optional(),
  hasLevels: z.boolean().optional(),
  sortOrder: z.number().int().min(0).optional(),
  archived: z.boolean().optional(),
});

// ── 分部 ────────────────────────────────────────────────────────────────────

const locationName = z.string().trim().min(1, "請輸入分部名稱").max(30);
/** Blank clears the address. */
const locationAddress = z
  .string()
  .trim()
  .max(200)
  .transform((v) => v || null)
  .nullable();

export const createLocationSchema = z.object({
  name: locationName,
  address: locationAddress.optional(),
});

export const updateLocationSchema = z.object({
  name: locationName.optional(),
  address: locationAddress.optional(),
  archived: z.boolean().optional(),
});

/** The classroom's full location list in its new order (archived included). */
export const reorderLocationsSchema = z.object({
  ids: z.array(positiveInt).min(1),
});

/** 套用到既有課程：老師勾選的課（只改還沒設定分部的）。 */
export const assignLocationSchema = z.object({
  locationId: positiveInt,
  lessonIds: z.array(positiveInt).min(1).max(500),
});

export const locationSettingsSchema = z.object({
  lineListed: z.boolean(),
});

// ── 老師 ────────────────────────────────────────────────────────────────────

const teacherName = z.string().trim().min(1, "請輸入老師名字").max(30);
/** Blank clears the note. */
const teacherNote = z
  .string()
  .trim()
  .max(500)
  .transform((note) => note || null);

const teacherColor = z.enum(TEACHER_COLORS);
// No `icon`: the avatar icon was removed (2026-11-26). Old clients may still send one —
// these objects are non-strict, so it is dropped rather than rejected.

export const createTeacherSchema = z.object({
  name: teacherName,
  /** Omitted: the first palette colour no active teacher uses. */
  color: teacherColor.optional(),
  /** 這位老師上課的分部；整份取代。 */
  locationIds: z.array(positiveInt).max(50).optional(),
  note: teacherNote.nullish(),
  kind: z.enum(TEACHER_KINDS).optional(),
});

export const updateTeacherSchema = z.object({
  name: teacherName.optional(),
  color: teacherColor.optional(),
  /** 這位老師上課的分部；整份取代。 */
  locationIds: z.array(positiveInt).max(50).optional(),
  note: teacherNote.nullish(),
  kind: z.enum(TEACHER_KINDS).optional(),
  archived: z.boolean().optional(),
});

/** `?month=YYYY-MM` on the teacher stats routes; omitted = this Taipei month. */
export const teacherMonthQuerySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
});

// ── App 推播 ────────────────────────────────────────────────────────────────

export const pushTokenSchema = z.object({
  token: z.string().refine(isExpoPushToken, { message: "Not an Expo push token" }),
  platform: z.enum(["ios", "android"]),
});

export const deletePushTokenSchema = z.object({
  token: z.string().min(1),
});

// 瀏覽器 PushSubscription.toJSON() 的形狀。
export const webPushSubscriptionSchema = z.object({
  endpoint: z.url().startsWith("https://"),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
});

export const deleteWebPushSubscriptionSchema = z.object({
  endpoint: z.string().min(1),
});

export const notificationPreferenceSchema = z.union([
  z.object({ type: z.enum(NotificationType), scope: z.enum(NotificationScope) }),
  // 舊版 App（1.1 以前）只會送開／關。
  z.object({ type: z.enum(NotificationType), enabled: z.boolean() }),
]);

const assignableRole = z.enum(ASSIGNABLE_ROLES);

export const createInviteSchema = z.object({
  maxUses: z.coerce.number().int().min(1).max(100),
  role: assignableRole.default("assistant"),
  /** Required for a teacher invite; the joiner is linked to it. */
  teacherId: positiveInt.nullish(),
});

/** Either field may be sent alone. `teacherId: null` unlinks. */
export const updateMembershipSchema = z.object({
  role: assignableRole.optional(),
  teacherId: positiveInt.nullable().optional(),
});

// ── 課表事件 (ScheduleEvent) ────────────────────────────────────────────────

const dateKey = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "日期格式是 YYYY-MM-DD");
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "時間格式是 HH:mm");
/** Empty strings from a form mean "not set". */
const blankToNull = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), schema.nullish());

const scheduleEventFields = {
  kind: z.enum(SCHEDULE_EVENT_KINDS),
  title: blankToNull(z.string().trim().max(60)),
  startDate: dateKey,
  /** Omitted = a one-day event. */
  endDate: blankToNull(dateKey),
  startTime: blankToNull(clockTime),
  endTime: blankToNull(clockTime),
  danceStyleId: blankToNull(positiveInt),
  locationId: blankToNull(positiveInt),
  note: blankToNull(z.string().trim().max(500)),
  url: blankToNull(z.url({ protocol: /^https?$/ }).max(500)),
};

type EventShape = {
  startDate?: string;
  endDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
};

/** Shared range checks — on PATCH only when both ends arrive in the same body. */
function checkEventRange(value: EventShape, ctx: z.RefinementCtx) {
  if (value.startDate && value.endDate) {
    if (value.endDate < value.startDate) {
      ctx.addIssue({ code: "custom", path: ["endDate"], message: "結束日期不能早於開始日期" });
    } else {
      const days = (Date.parse(value.endDate) - Date.parse(value.startDate)) / 86_400_000 + 1;
      if (days > MAX_EVENT_DAYS) {
        ctx.addIssue({ code: "custom", path: ["endDate"], message: `最多 ${MAX_EVENT_DAYS} 天` });
      }
    }
  }
  if (value.endTime && value.startTime === null) {
    ctx.addIssue({ code: "custom", path: ["startTime"], message: "有結束時間就要有開始時間" });
  }
  if (value.startTime && value.endTime && value.endTime <= value.startTime) {
    ctx.addIssue({ code: "custom", path: ["endTime"], message: "結束時間要晚於開始時間" });
  }
}

export const createScheduleEventSchema = z.object(scheduleEventFields).superRefine((value, ctx) => {
  checkEventRange(value, ctx);
  if (value.endTime && !value.startTime) {
    ctx.addIssue({ code: "custom", path: ["startTime"], message: "有結束時間就要有開始時間" });
  }
});

export const updateScheduleEventSchema = z
  .object(scheduleEventFields)
  .partial()
  .superRefine(checkEventRange);

/** `GET /api/schedule-events?from=&to=` — Taipei date keys, inclusive. */
export const scheduleEventRangeSchema = z
  .object({ from: dateKey, to: dateKey })
  .refine((v) => v.to >= v.from, { message: "to 不能早於 from", path: ["to"] });

// ── 每月課表海報 (SchedulePoster) ───────────────────────────────────────────

export const monthKeySchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "月份格式是 YYYY-MM");

export const setSchedulePosterSchema = z.object({
  imageUrl: z.string().max(1000),
  width: z.coerce.number().int().positive().max(20000).nullish(),
  height: z.coerce.number().int().positive().max(20000).nullish(),
});
