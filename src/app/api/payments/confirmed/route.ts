import { badRequest } from "@/lib/apiError";
import { apiRoute } from "@/lib/apiRoute";
import { toTaipeiMonthKey } from "@/lib/taipei-date";
import { getConfirmedPayments } from "@/service/payments";

const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;

// 收款頁「已確認」：這個月確認收款的每一筆（課卡＋單堂＋整期）。`?month=YYYY-MM`，省略 = 這個月。
export const GET = apiRoute(async ({ request, classroomId }) => {
  const month = new URL(request.url).searchParams.get("month") ?? toTaipeiMonthKey(new Date());
  if (!MONTH_KEY.test(month)) throw badRequest("INVALID_MONTH");
  return getConfirmedPayments(classroomId, month);
});
