import { apiRoute, parseBody } from "@/lib/apiRoute";
import { monthKeySchema, setSchedulePosterSchema } from "@/lib/schemas";
import { deleteSchedulePoster, getSchedulePoster, setSchedulePoster } from "@/service/schedulePosters";

// 每月課表海報（老師行事曆用）。學生看的跟著 /api/liff/schedule 回。
type Params = { month: string };

export const GET = apiRoute<Params>(async ({ params, classroomId }) => ({
  poster: await getSchedulePoster(classroomId, monthKeySchema.parse(params.month)),
}));

/** Upsert — uploading again replaces that month's poster. */
export const PUT = apiRoute<Params>(async ({ request, params, classroomId }) => {
  const month = monthKeySchema.parse(params.month);
  const input = await parseBody(request, setSchedulePosterSchema);
  return { poster: await setSchedulePoster(classroomId, month, input) };
});

export const DELETE = apiRoute<Params>(async ({ params, classroomId }) => {
  await deleteSchedulePoster(classroomId, monthKeySchema.parse(params.month));
  return { success: true };
});
