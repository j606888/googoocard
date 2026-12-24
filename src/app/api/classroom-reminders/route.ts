import { apiRoute, parseBody } from "@/lib/apiRoute";
import { assertAdmin } from "@/lib/authz";
import { reminderSettingsSchema } from "@/lib/schemas";
import { getReminderSettings, updateReminderSettings } from "@/service/classroomReminders";

// 教室設定 → 學生提醒（續卡、課卡到期）。會花 LINE 額度、直接發給學生，所以只給管理員。
export const GET = apiRoute(async ({ classroomId, role }) => {
  assertAdmin(role);
  return getReminderSettings(classroomId);
});

export const PATCH = apiRoute(async ({ request, classroomId, role }) => {
  assertAdmin(role);
  return updateReminderSettings(classroomId, await parseBody(request, reminderSettingsSchema));
});
