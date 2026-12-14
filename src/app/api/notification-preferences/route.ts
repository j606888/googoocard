import { NotificationType } from "@prisma/client";
import prisma from "@/lib/prisma";
import { ApiError } from "@/lib/apiError";
import { apiRoute, parseBody } from "@/lib/apiRoute";
import { notificationPreferenceSchema } from "@/lib/schemas";
import {
  NOTIFICATION_DEFINITIONS,
  activeType,
  defaultScope,
  effectiveScope,
  scopeHint,
  scopeOptions,
  switchedOnScope,
} from "@/lib/notificationTypes";

// 目前教室的推播偏好（src/lib/notificationTypes.ts）。沒存過的類別 = 建議的預設。
//
// GET（無參數）：舊版 App 用的 `{ [type]: boolean }`（開 = 範圍不是 OFF），所有類別都列，
//   已合併的舊類別（待確認收款、出席沒有課卡）= 下課結帳的狀態。
// GET ?v=2：`{ items: [...] }`，只列這個身分看得到的，照設定頁的順序——網頁與 App 直接照這份畫，
//   文字、範例、建議都在裡面。`hint` 是 1.1 版 App 列表上的小字。

export const GET = apiRoute(async ({ request, userId, classroomId, role }) => {
  const rows = await prisma.notificationPreference.findMany({
    where: { userId, classroomId },
    select: { type: true, scope: true },
  });
  const saved = new Map(rows.map((r) => [r.type, r.scope]));

  if (new URL(request.url).searchParams.get("v") === "2") {
    const items = NOTIFICATION_DEFINITIONS.flatMap((d) => {
      const options = scopeOptions(d.type, role);
      if (options.length === 0) return [];
      return [
        {
          type: d.type,
          group: d.group,
          label: d.label,
          hint: d.when,
          scope: effectiveScope(d.type, role, saved.get(d.type)),
          options,
          optionHints: Object.fromEntries(options.map((o) => [o, scopeHint(d.type, role, o)])),
          recommended: defaultScope(d.type, role),
          switchOn: switchedOnScope(d.type, role),
          example: d.example,
          when: d.when,
          who: d.who,
          opens: d.opens,
          fallback: d.fallback,
        },
      ];
    });
    return { items };
  }

  return Object.fromEntries(
    Object.values(NotificationType).map((type) => [
      type,
      effectiveScope(type, role, saved.get(activeType(type))) !== "OFF",
    ])
  ) as Record<NotificationType, boolean>;
});

// 收 `{ type, scope }`，或舊版 App 的 `{ type, enabled }`（開 = 這一類打開時的範圍）。
export const PUT = apiRoute(async ({ request, userId, classroomId, role }) => {
  const body = await parseBody(request, notificationPreferenceSchema);
  const type = activeType(body.type);
  const scope =
    "scope" in body ? body.scope : body.enabled ? switchedOnScope(type, role) : "OFF";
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

// 恢復建議設定：刪掉這間教室存過的偏好，之後跟著預設走。
export const DELETE = apiRoute(async ({ userId, classroomId }) => {
  await prisma.notificationPreference.deleteMany({ where: { userId, classroomId } });
  return { success: true };
});
