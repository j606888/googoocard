import { apiRoute, parseId } from "@/lib/apiRoute";
import { ApiError } from "@/lib/apiError";
import { findLessonInClassroom } from "@/lib/authz";
import { checkLessonDeletion } from "@/service/lessonDeletion";

/** 這門課現在能不能刪、會一起刪掉什麼——課程設定的「刪除課程」按下去時問。 */
export const GET = apiRoute<{ id: string }>(async ({ params, classroomId }) => {
  const lessonId = parseId(params.id, "lesson id");
  if (!(await findLessonInClassroom(lessonId, classroomId))) {
    throw new ApiError(404, "NOT_FOUND", "Lesson not found");
  }
  return checkLessonDeletion(lessonId);
});
