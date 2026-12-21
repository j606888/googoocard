import { badRequest } from "@/lib/apiError";
import { apiRoute } from "@/lib/apiRoute";
import { getIncomeMonth } from "@/service/incomeMonth";

const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;

// 收入頁一個月的全部資料（課程、分潤、課卡）。算法在 src/service/incomeMonth.ts。
export const GET = apiRoute<{ month: string }>(async ({ params, classroomId, userId, role }) => {
  if (!MONTH_KEY.test(params.month)) throw badRequest("INVALID_MONTH");
  return getIncomeMonth(classroomId, userId, role, params.month);
});
