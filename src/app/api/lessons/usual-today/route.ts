import { apiRoute } from "@/lib/apiRoute";
import { isAdminRole } from "@/lib/roles";
import { usualUnopenedFor } from "@/service/usualLessons";

/** 今天頁的「平常有課、今天還沒開」：管理員看全教室，其他人看自己教的、當小幫手的。 */
export const GET = apiRoute(async ({ classroomId, userId, role }) => ({
  lessons: await usualUnopenedFor(classroomId, new Date(), { userId, isAdmin: isAdminRole(role) }),
}));
