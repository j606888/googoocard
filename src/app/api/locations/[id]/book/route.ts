import { apiRoute, parseBody, parseId } from "@/lib/apiRoute";
import { assertAdmin } from "@/lib/authz";
import { locationBookSchema } from "@/lib/locationBookSchema";
import { getLocationBook, saveLocationBook } from "@/service/locationBook";

// 分部帳（只給管理員）：看帳、存「錢在誰手上／從哪天起算」。算法在 src/service/locationBook.ts。
export const GET = apiRoute<{ id: string }>(async ({ params, classroomId, role }) => {
  assertAdmin(role);
  return getLocationBook(parseId(params.id), classroomId);
});

export const PUT = apiRoute<{ id: string }>(async ({ request, params, classroomId, role }) => {
  assertAdmin(role);
  return saveLocationBook(parseId(params.id), classroomId, await parseBody(request, locationBookSchema));
});
