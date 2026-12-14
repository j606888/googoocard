import type { NotificationType } from "@prisma/client";
import prisma from "@/lib/prisma";
import { sendExpoPush } from "@/lib/expoPush";
import { sendWebPush, webPushConfigured } from "@/lib/webPush";
import { outboundPushDisabled } from "@/lib/appEnv";
import { countTodos } from "@/service/todos";
import { effectiveScope } from "@/lib/notificationTypes";
import { isAdminRole } from "@/lib/roles";

export type TodoPush = {
  type: NotificationType;
  title: string;
  body: string;
  /** 點開通知後開的站內路徑（App 在 WebView 裡開，網頁由 service worker 開）。 */
  path: string;
};

/**
 * 這則推播跟哪堂課、哪位學生有關——決定「只收我的課」的人收不收：
 * - `lessonId`：我教或當小幫手的這堂課。
 * - 只有 `studentId`：這位學生 MINE_STUDENT_DAYS 天內上過我的課。
 * - 都沒有：整間教室的事，只有選「全教室」的人收。
 *
 * 下課結帳（CHECKOUT）例外：找不到有帳號的老師或小幫手時（外師的課、沒上過課的學生買卡），
 * 選「我的課」的管理員也收——不然欠款沒有人會知道。
 */
export type PushContext = { lessonId?: number; studentId?: number };

/** 「跟我的課有關的學生」看多久內的出席。 */
export const MINE_STUDENT_DAYS = 30;

/**
 * 有新的待處理事項時，推給教室成員：每個人依自己的範圍（關／我的課／全教室，
 * 沒設過就用預設，見 src/lib/notificationTypes.ts）決定收不收。
 * 所有教室都會發（2026-10 拿掉了教室白名單）：真正的開關在老師自己——
 * 沒裝 App、沒在瀏覽器開啟通知的人本來就收不到。
 *
 * **永遠不 throw**：呼叫端是學生買卡、點名這些主流程，推播失敗只能記 log，
 * 不能讓主流程跟著失敗。呼叫時機一律在交易 commit 之後。
 */
export async function notifyClassroom(
  classroomId: number,
  push: TodoPush,
  context: PushContext = {}
): Promise<void> {
  try {
    const [members, saved] = await Promise.all([
      prisma.membership.findMany({
        // 封存的教室沒有 apiRoute 幫忙擋，要自己排除。
        where: { classroomId, classroom: { deletedAt: null } },
        select: { userId: true, role: true },
      }),
      prisma.notificationPreference.findMany({
        where: { classroomId, type: push.type },
        select: { userId: true, scope: true },
      }),
    ]);
    const savedBy = new Map(saved.map((p) => [p.userId, p.scope]));
    const userIds: number[] = [];
    const mineOnly: number[] = [];
    for (const m of members) {
      const scope = effectiveScope(push.type, m.role, savedBy.get(m.userId));
      if (scope === "ALL") userIds.push(m.userId);
      else if (scope === "MINE") mineOnly.push(m.userId);
    }
    if (mineOnly.length > 0) {
      const related = await relatedUserIds(classroomId, context);
      const nobody = push.type === "CHECKOUT" && !members.some((m) => related.has(m.userId));
      const admins = new Set(members.filter((m) => isAdminRole(m.role)).map((m) => m.userId));
      userIds.push(...mineOnly.filter((id) => related.has(id) || (nobody && admins.has(id))));
    }
    await sendToUsers(userIds, classroomId, push);
  } catch (error) {
    console.error("[push] notifyClassroom failed", error);
  }
}

/** 跟這則推播有關的課（context）的老師＋小幫手的帳號。 */
async function relatedUserIds(classroomId: number, context: PushContext): Promise<Set<number>> {
  let lessonIds: number[] = [];
  if (context.lessonId) {
    lessonIds = [context.lessonId];
  } else if (context.studentId) {
    const since = new Date(Date.now() - MINE_STUDENT_DAYS * 24 * 60 * 60 * 1000);
    const lessons = await prisma.lesson.findMany({
      where: {
        classroomId,
        periods: {
          some: {
            startTime: { gte: since },
            attendanceRecords: { some: { studentId: context.studentId } },
          },
        },
      },
      select: { id: true },
    });
    lessonIds = lessons.map((l) => l.id);
  }
  if (lessonIds.length === 0) return new Set();

  const teachers = await prisma.teacher.findMany({
    where: {
      classroomId,
      userId: { not: null },
      OR: [
        { lessons: { some: { lessonId: { in: lessonIds } } } },
        { assistedLessons: { some: { lessonId: { in: lessonIds } } } },
      ],
    },
    select: { userId: true },
  });
  return new Set(teachers.map((t) => t.userId!));
}

/**
 * 推給教室裡指定的幾個人（例如某堂課的老師＋小幫手、被排課的人、管理員），
 * 排除把這類關掉的人（範圍 = 關，或這個身分看不到這一類）；
 * 不是這間教室成員（被移除了）或教室已封存的也不發。**永遠不 throw**。
 */
export async function notifyMembers(
  classroomId: number,
  userIds: number[],
  push: TodoPush
): Promise<void> {
  if (userIds.length === 0) return;
  try {
    const [members, saved] = await Promise.all([
      prisma.membership.findMany({
        where: { classroomId, userId: { in: userIds }, classroom: { deletedAt: null } },
        select: { userId: true, role: true },
      }),
      prisma.notificationPreference.findMany({
        where: { classroomId, type: push.type, userId: { in: userIds } },
        select: { userId: true, scope: true },
      }),
    ]);
    const savedBy = new Map(saved.map((p) => [p.userId, p.scope]));
    const targets = [
      ...new Set(
        members
          .filter((m) => effectiveScope(push.type, m.role, savedBy.get(m.userId)) !== "OFF")
          .map((m) => m.userId)
      ),
    ];
    await sendToUsers(targets, classroomId, push);
  } catch (error) {
    console.error("[push] notifyMembers failed", error);
  }
}

/** 推播的內容。`type` 會帶進通知的 data 和瀏覽器通知的 tag（同 tag 的會被取代）。 */
export type PushMessage = { type: string; title: string; body: string; path: string };

async function sendToUsers(userIds: number[], classroomId: number, push: PushMessage) {
  if (userIds.length === 0) return;
  // staging 的資料是正式環境複製來的，推播 token 都是真的手機（src/lib/appEnv.ts）。
  if (outboundPushDisabled()) {
    console.warn(`[push] staging: not sent — ${push.title}`);
    return;
  }

  // 圖示數字 = 這間教室的待處理總數。屬於多間教室的人只會看到觸發這次推播的
  // 那一間，打開後會用自己目前的教室重新算。只在真的有裝置要發時才算
  // （每間教室都會走到這裡，大多數老師沒開通知）。
  let counting: Promise<number> | undefined;
  const badge = () => (counting ??= countTodos(classroomId));

  // 兩個管道各自吞錯，一邊壞了不影響另一邊。
  await Promise.all([
    sendToApps(userIds, classroomId, push, badge).catch((error) =>
      console.error("[push] app push failed", error)
    ),
    sendToBrowsers(userIds, classroomId, push, badge).catch((error) =>
      console.error("[push] web push failed", error)
    ),
  ]);
}

async function sendToApps(
  userIds: number[],
  classroomId: number,
  push: PushMessage,
  badge: () => Promise<number>
) {
  const tokens = await prisma.pushToken.findMany({
    where: { userId: { in: userIds } },
    select: { id: true, token: true },
  });
  if (tokens.length === 0) return;

  const count = await badge();
  const tickets = await sendExpoPush(
    tokens.map((t) => ({
      to: t.token,
      title: push.title,
      body: push.body,
      badge: count,
      sound: "default" as const,
      data: { classroomId, type: push.type, path: push.path },
    }))
  );

  // App 被刪掉或關掉通知後，Expo 會回 DeviceNotRegistered——這種 token 不會再好了。
  const deadIds = tokens
    .filter((_, i) => {
      const ticket = tickets[i];
      return ticket?.status === "error" && ticket.details?.error === "DeviceNotRegistered";
    })
    .map((t) => t.id);
  if (deadIds.length > 0) {
    await prisma.pushToken.deleteMany({ where: { id: { in: deadIds } } });
  }
}

async function sendToBrowsers(
  userIds: number[],
  classroomId: number,
  push: PushMessage,
  badge: () => Promise<number>
) {
  if (!webPushConfigured()) return;
  const subscriptions = await prisma.webPushSubscription.findMany({
    where: { userId: { in: userIds } },
    select: { id: true, endpoint: true, p256dh: true, auth: true },
  });
  if (subscriptions.length === 0) return;
  const count = await badge();

  // 先切到通知所屬的教室再開頁面（src/app/notification/page.tsx）。
  const url = `/notification?classroomId=${classroomId}&next=${encodeURIComponent(push.path)}`;
  const results = await Promise.all(
    subscriptions.map((sub) =>
      sendWebPush(sub, { title: push.title, body: push.body, url, badge: count, tag: `${push.type}:${push.path}` })
    )
  );

  const goneIds = subscriptions.filter((_, i) => results[i] === "gone").map((s) => s.id);
  if (goneIds.length > 0) {
    await prisma.webPushSubscription.deleteMany({ where: { id: { in: goneIds } } });
  }
}
