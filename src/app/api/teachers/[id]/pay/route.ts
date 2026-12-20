import { apiRoute, parseId, parseQuery } from "@/lib/apiRoute";
import { notFound } from "@/lib/apiError";
import { teacherMonthQuerySchema } from "@/lib/schemas";
import { toTaipeiMonthKey } from "@/lib/taipei-date";
import { getTeacherPay } from "@/service/teacherPay";

// 老師細節頁「薪資」：這個月照分潤規則算到他的每一堂（src/service/teacherPay.ts）。
export const GET = apiRoute<{ id: string }>(async ({ request, params, classroomId }) => {
  const id = parseId(params.id);
  const { month } = parseQuery(request, teacherMonthQuerySchema);
  const pay = await getTeacherPay(id, classroomId, month ?? toTaipeiMonthKey(new Date()));
  if (!pay) throw notFound("Teacher");
  return pay;
});
