import { ApiError } from "@/lib/apiError";
import { publicApiRoute } from "@/lib/apiRoute";
import { cronAuthorized } from "@/lib/cronAuth";
import { sendAttendanceOverdue } from "@/service/attendanceOverdue";

export const maxDuration = 60;

/** 每天早上 9 點（台北）推「昨天還沒點名」給管理員；vercel.json 的 attendance-overdue 排程。 */
export const GET = publicApiRoute(async ({ request }) => {
  if (!cronAuthorized(request)) {
    throw new ApiError(401, "UNAUTHORIZED");
  }
  const result = await sendAttendanceOverdue(new Date());
  console.log(`[cron] attendance-overdue: periods=${result.periods} classrooms=${result.classrooms}`);
  return result;
});
