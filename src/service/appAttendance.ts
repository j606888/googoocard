import prisma from "@/lib/prisma";
import { notFound } from "@/lib/apiError";
import { formatMoney } from "@/lib/money";
import { rowCardLine } from "@/hooks/attendanceFlow";
import { previewPeriodCards, type CardPreview } from "@/service/attendancePreview";
import { getTrialRoster } from "@/service/trialRoster";
import { enrollmentsCoveringPeriod } from "@/service/termEnrollment";

/**
 * App 原生點名頁（mobile/src/app/check.tsx）要的整包資料，一次給齊——App 把它整包存在手機裡，
 * 沒網路也打得開、先勾、連上再送（2026-12 全站優化 2-2，設計稿 A「原生只勾人」）。
 *
 * 原生頁只做「誰有來」：沒卡、多張卡都不擋，怎麼付、換哪張卡到網頁的下課結帳頁處理。
 * 所以這裡每一列只給一個標籤和一行字，文字由伺服器決定（跟網頁同一支預覽 `previewPeriodCards`），
 * App 不自己判斷卡況。
 *
 * `mode: "web"` = 這堂 App 不接、照舊開網頁的點名頁：已經點過名（要走修改點名）、
 * 或有人報了整期（請假要一起送，原生頁沒有那一區）。
 */
export type AppAttendanceRow = {
  id: number;
  name: string;
  avatarUrl: string;
  note: string | null;
  /**
   * checked = 這堂已經有紀錄（自助簽到…），進頁就勾著；expected = 預計會來（預約、體驗名單）；
   * roster = 這門課名冊上的人；other = 教室其他學生（收起來，勾了才顯示卡況）。
   */
  group: "checked" | "expected" | "roster" | "other";
  /** 「自助簽到」「體驗報名」——接在第二行前面。 */
  origins: string[];
  tag: { tone: "danger" | "warning" | "neutral"; label: string } | null;
  /** 「8 堂卡 · 剩 5 → 4」；沒卡是「沒有課卡 · 下課結帳再處理」。 */
  line: string | null;
  /** 學生簽到時留的話、老師登記預約時的備註。 */
  studentNote: string | null;
  bookingNote: string | null;
  /** 有好幾張卡、引擎不替老師決定時先扣的那張（剩最少的），送出時放進 cardChoices。 */
  defaultCardId: number | null;
};

const MAX_OTHERS_PREVIEWED = 200;

function describe(preview: CardPreview | undefined): Pick<AppAttendanceRow, "tag" | "line" | "defaultCardId"> {
  if (!preview) return { tag: null, line: null, defaultCardId: null };
  switch (preview.kind) {
    case "none":
      return { tag: { tone: "danger", label: "沒卡" }, line: "沒有課卡 · 下課結帳再處理", defaultCardId: null };
    case "choose":
      return {
        tag: { tone: "neutral", label: `${preview.count} 張卡` },
        line: `有 ${preview.count} 張卡 · 先扣剩最少的那張`,
        defaultCardId: preview.options[0]?.studentCardId ?? null,
      };
    case "auto":
      return {
        tag:
          preview.unpaidAmount > 0
            ? { tone: "danger", label: `未付 $${formatMoney(preview.unpaidAmount)}` }
            : preview.remainingAfter <= 0
              ? { tone: "warning", label: preview.remaining <= 1 ? "最後 1 堂" : "這次用完" }
              : null,
        line: rowCardLine(preview),
        defaultCardId: null,
      };
    case "covered":
      return {
        tag: preview.unpaidAmount > 0 ? { tone: "danger", label: `未付 $${formatMoney(preview.unpaidAmount)}` } : null,
        line: rowCardLine(preview),
        defaultCardId: null,
      };
    default:
      return { tag: null, line: rowCardLine(preview), defaultCardId: null };
  }
}

export async function getAppAttendance(lessonId: number, periodId: number, classroomId: number) {
  const lesson = await prisma.lesson.findFirst({
    where: { id: lessonId, classroomId },
    select: {
      id: true,
      name: true,
      location: { select: { name: true } },
      students: { select: { studentId: true } },
    },
  });
  if (!lesson) throw notFound("Lesson");
  const period = await prisma.lessonPeriod.findFirst({
    where: { id: periodId, lessonId },
    select: {
      id: true,
      startTime: true,
      endTime: true,
      attendanceTakenAt: true,
      bookings: { select: { studentId: true, note: true } },
      attendanceRecords: { select: { studentId: true, source: true, studentNote: true } },
    },
  });
  if (!period) throw notFound("Lesson period");

  const [students, trials, covering] = await Promise.all([
    prisma.student.findMany({
      where: { classroomId, archivedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true, avatarUrl: true, note: true },
    }),
    getTrialRoster(lessonId, classroomId),
    enrollmentsCoveringPeriod(prisma, lessonId, periodId),
  ]);

  const head = {
    /** 待送的點名要等「目前教室」是這一間才送得出去（App 的 token 跟著目前教室）。 */
    classroomId,
    lesson: { id: lesson.id, name: lesson.name, locationName: lesson.location?.name ?? null },
    period: { id: period.id, startTime: period.startTime, endTime: period.endTime },
  };
  if (period.attendanceTakenAt !== null || covering.size > 0) {
    return { ...head, mode: "web" as const, rows: [] as AppAttendanceRow[], recordStudentIds: [] as number[] };
  }

  const records = new Map(period.attendanceRecords.map((r) => [r.studentId, r]));
  const bookings = new Map(period.bookings.map((b) => [b.studentId, b.note]));
  const trialIds = new Set(trials.entries.filter((e) => e.status === "registered").map((e) => e.student.id));
  const rosterIds = new Set(lesson.students.map((s) => s.studentId));
  const groupOf = (id: number): AppAttendanceRow["group"] =>
    records.has(id) ? "checked" : bookings.has(id) || trialIds.has(id) ? "expected" : rosterIds.has(id) ? "roster" : "other";

  // 名冊、已有紀錄、預約的人預覽一律會算；體驗名單和名冊外的人要自己帶 id 過去。
  const extraStudentIds = students
    .filter((s) => trialIds.has(s.id) || groupOf(s.id) === "other")
    .sort((a, b) => Number(trialIds.has(b.id)) - Number(trialIds.has(a.id)))
    .slice(0, MAX_OTHERS_PREVIEWED)
    .map((s) => s.id);
  const previews = (await previewPeriodCards({ lessonId, periodId, classroomId, extraStudentIds })) ?? {};

  const rows: AppAttendanceRow[] = students.map((student) => {
    const record = records.get(student.id);
    return {
      id: student.id,
      name: student.name,
      avatarUrl: student.avatarUrl,
      note: student.note,
      group: groupOf(student.id),
      origins: [record?.source === "STUDENT" && "自助簽到", trialIds.has(student.id) && "體驗報名"].filter(
        (o): o is string => Boolean(o)
      ),
      ...describe(previews[student.id]),
      studentNote: record?.studentNote ?? null,
      bookingNote: bookings.get(student.id) ?? null,
    };
  });

  return { ...head, mode: "native" as const, rows, recordStudentIds: [...records.keys()] };
}
