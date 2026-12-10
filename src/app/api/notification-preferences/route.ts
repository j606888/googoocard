import { NotificationType } from "@prisma/client";
import prisma from "@/lib/prisma";
import { ApiError } from "@/lib/apiError";
import { apiRoute, parseBody } from "@/lib/apiRoute";
import { notificationPreferenceSchema } from "@/lib/schemas";
import {
  NOTIFICATION_DEFINITIONS,
  effectiveScope,
  scopeOptions,
} from "@/lib/notificationTypes";

// 目前教室的推播偏好（src/lib/notificationTypes.ts）。沒存過的類別 = 依身分的預設。
//
// GET（無參數）：舊版 App 用的 `{ [type]: boolean }`（開 = 範圍不是 OFF），所有類別都列。
// GET ?v=2：`{ items: [{ type, label, hint, scope, options }] }`，只列這個身分看得到的，
//   照設定頁的順序——網頁與新版 App 直接照這份畫，不寫死類別。

export const GET = apiRoute(async ({ request, userId, classroomId, role }) => {
  const rows = await prisma.notificationPreference.findMany({
    where: { userId, classroomId },
    select: { type: true, scope: true },
  });
  const saved = new Map(rows.map((r) => [r.type, r.scope]));

  if (new URL(request.url).searchParams.get("v") === "2") {
    const items = NOTIFICATION_DEFINITIONS.flatMap(({ type, label, hint }) => {
      const options = scopeOptions(type, role);
      if (options.length === 0) return [];
      return [{ type, label, hint, scope: effectiveScope(type, role, saved.get(type)), options }];
    });
    return { items };
  }

  return Object.fromEntries(
    Object.values(NotificationType).map((type) => [
      type,
      effectiveScope(type, role, saved.get(type)) !== "OFF",
    ])
  ) as Record<NotificationType, boolean>;
});

// 收 `{ type, scope }`，或舊版 App 的 `{ type, enabled }`（開 = 回到依身分的預設）。
export const PUT = apiRoute(async ({ request, userId, classroomId, role }) => {
  const body = await parseBody(request, notificationPreferenceSchema);
  const { type } = body;
  // 舊版 App 打開 = 回到依身分的預設：刪掉這一列，之後身分變了也跟著變。
  if ("enabled" in body && body.enabled) {
    await prisma.notificationPreference.deleteMany({ where: { userId, classroomId, type } });
    const scope = effectiveScope(type, role, undefined);
    return { type, scope, enabled: scope !== "OFF" };
  }
  const scope = "scope" in body ? body.scope : "OFF";
  if (!scopeOptions(type, role).includes(scope)) {
    throw new ApiError(400, "INVALID_SCOPE");
  }
  await prisma.notificationPreference.upsert({
    where: { userId_classroomId_type: { userId, classroomId, type } },
    create: { userId, classroomId, type, scope },
    update: { scope },
  });
  return { type, scope, enabled: scope !== "OFF" };
});
