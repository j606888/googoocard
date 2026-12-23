import { apiRoute, parseId } from "@/lib/apiRoute";
import { getAppAttendance } from "@/service/appAttendance";

type Params = { id: string; periodId: string };

// App 原生點名頁的整包資料（名單、每列的卡況文字、這堂 App 接不接）。唯讀。
export const GET = apiRoute<Params>(async ({ params, classroomId }) =>
  getAppAttendance(parseId(params.id, "lesson id"), parseId(params.periodId, "period id"), classroomId)
);
