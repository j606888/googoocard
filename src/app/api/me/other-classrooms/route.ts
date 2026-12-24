import { sessionRoute } from "@/lib/apiRoute";
import { decodeAuthToken } from "@/lib/auth";
import { getOtherClassroomsToday } from "@/service/otherClassrooms";

/** 今天頁：「其他教室今天：Hustle 19:30 Zouk」。只看呼叫的人自己有加入的教室。 */
export const GET = sessionRoute(async ({ userId }) => {
  const { classroomId } = await decodeAuthToken();
  return getOtherClassroomsToday(userId, classroomId);
});
