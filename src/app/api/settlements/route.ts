import { apiRoute } from "@/lib/apiRoute";
import { settlementReminders } from "@/service/daySettlement";

// 今天頁、點名完成頁的結算單入口：這個人能看的分部，今天有沒有課、哪幾天還沒鎖。
export const GET = apiRoute(async ({ classroomId, userId, role }) => settlementReminders({ classroomId, userId, role }));
