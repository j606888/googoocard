import { apiRoute } from "@/lib/apiRoute";
import { searchClassroom } from "@/service/search";

const MAX_QUERY_LENGTH = 50;

// 全站搜尋（⌘K）：`?q=` 找這間教室的學生、課程、卡號。空字串回空結果。
export const GET = apiRoute(async ({ request, classroomId }) => {
  const q = (new URL(request.url).searchParams.get("q") ?? "").slice(0, MAX_QUERY_LENGTH);
  return searchClassroom(classroomId, q);
});
