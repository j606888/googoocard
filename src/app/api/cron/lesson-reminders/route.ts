import { ApiError } from "@/lib/apiError";
import { publicApiRoute } from "@/lib/apiRoute";
import { cronAuthorized } from "@/lib/cronAuth";
import { sendLessonReminders } from "@/service/lessonReminders";

export const maxDuration = 60;

/**
 * 「我的課」排程提醒（上課前、該點名了、下課結帳、平常有課今天還沒開），vercel.json 的 schedules 每 5 分鐘打一次。
 * GET + CRON_SECRET：path 型排程，Vercel 會帶 `Authorization: Bearer <CRON_SECRET>`。
 * 重複打不會重複推（每個時段各只發一次，見 src/service/lessonReminders.ts）。
 */
export const GET = publicApiRoute(async ({ request }) => {
  if (!cronAuthorized(request)) {
    throw new ApiError(401, "UNAUTHORIZED");
  }
  const result = await sendLessonReminders(new Date());
  console.log(
    `[cron] lesson-reminders: lessonStart=${result.lessonStart} attendanceDue=${result.attendanceDue} checkout=${result.checkout} usualUnopened=${result.usualUnopened} studentLesson=${result.studentLesson}`
  );
  return result;
});
