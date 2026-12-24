import prisma from "@/lib/prisma";
import { badRequest, notFound } from "@/lib/apiError";
import { dateFromKey, keyFromDate, lapsed } from "@/lib/cardValidity";
import { buildExpiryReminderFlex, pushMessage } from "@/lib/line";
import { formatCardSerial } from "@/lib/cardSerial";
import { isAppleIdentity } from "@/lib/studentIdentity";
import { addDaysToDateKey, toTaipeiDateKey } from "@/lib/taipei-date";
import { lineUsersWithApp, pushToStudentApps } from "@/service/studentPush";
import { refreshNeedsRenewalTag } from "@/service/studentTag";

/** 還能用、也沒被轉走的卡。 */
const LIVE_CARD = { expiredAt: null, convertedToId: null, transferredToId: null } as const;

/** 期限過了的卡停用（每天凌晨跑）。`remainingSessions` 不歸零，跟手動停用一致；改期限就能救回來。 */
export async function expireOverdueCards(now: Date): Promise<number> {
  const cards = await prisma.studentCard.findMany({
    where: { ...LIVE_CARD, validUntil: { lt: dateFromKey(toTaipeiDateKey(now)) } },
    select: {
      id: true,
      studentId: true,
      serialNumber: true,
      remainingSessions: true,
      validUntil: true,
      card: { select: { name: true, classroomId: true } },
    },
  });
  let expired = 0;
  for (const card of cards) {
    // 用讀到的那個期限當條件：這幾秒內老師剛好延長了就不要停用。
    const { count } = await prisma.studentCard.updateMany({
      where: { id: card.id, ...LIVE_CARD, validUntil: card.validUntil },
      data: { expiredAt: now },
    });
    if (count !== 1) continue;
    expired += 1;
    // 早就用完的卡過期沒有意義，不寫進動態。
    if (card.remainingSessions === 0) continue;
    await prisma.event.create({
      data: {
        title: "課卡到期",
        description: `${formatCardSerial(card.serialNumber)}「${card.card.name}」到期，剩 ${card.remainingSessions} 堂沒用到`,
        studentId: card.studentId,
        resourceType: "studentCard",
        resourceId: card.id,
      },
    });
    await // 半夜跑的，不推播老師；「已經沒卡」清單早上就看得到。
    await refreshNeedsRenewalTag(card.studentId, card.card.classroomId, { silent: true });
  }
  return expired;
}

/** 老師改一張卡的期限（延長、改短、拿掉）。因為過期被停用的卡，延到今天以後就恢復可用。 */
export async function setCardValidity({
  studentId,
  studentCardId,
  classroomId,
  validUntil,
}: {
  studentId: number;
  studentCardId: number;
  classroomId: number;
  /** 台北日期；null = 不限期。 */
  validUntil: string | null;
}) {
  const card = await prisma.studentCard.findFirst({
    where: { id: studentCardId, studentId, student: { classroomId } },
    include: { card: { select: { name: true } } },
  });
  if (!card) throw notFound("Student card");
  const revive = lapsed(card);
  if (card.convertedToId || card.transferredToId || (card.expiredAt && !revive)) {
    throw badRequest("CARD_ALREADY_ENDED", "This card has ended");
  }
  if (validUntil !== null && validUntil < toTaipeiDateKey(new Date())) {
    throw badRequest("DATE_IN_PAST", "The new date must be today or later");
  }
  await prisma.$transaction([
    prisma.studentCard.update({
      where: { id: card.id },
      data: {
        validUntil: validUntil === null ? null : dateFromKey(validUntil),
        expiryRemindedAt: null,
        ...(revive ? { expiredAt: null } : {}),
      },
    }),
    prisma.event.create({
      data: {
        title: "改課卡期限",
        description: `${formatCardSerial(card.serialNumber)}「${card.card.name}」${
          card.validUntil ? keyFromDate(card.validUntil).replaceAll("-", "/") : "不限期"
        } → ${validUntil ? validUntil.replaceAll("-", "/") : "不限期"}`,
        studentId,
        resourceType: "studentCard",
        resourceId: card.id,
      },
    }),
  ]);
  await refreshNeedsRenewalTag(studentId, classroomId);
}

export type ExpiryCandidate = {
  studentId: number;
  studentName: string;
  classroomId: number;
  lineUserId: string;
  /** 有裝 App 走 App，沒裝才走 LINE（會用到推播額度）。 */
  channel: "app" | "line";
  cards: { id: number; name: string; remaining: number; validUntil: string }[];
};

/**
 * 快到期、還有堂數、還沒提醒過的人。一位學生一則，同時快到期的卡寫在一起。
 * `classrooms` 省略 = 開了到期提醒的教室；設定頁的預覽會指定一間。
 */
export async function scanExpiringCards(now: Date, classroomId?: number, days?: number): Promise<ExpiryCandidate[]> {
  const classrooms = await prisma.classroom.findMany({
    where: { deletedAt: null, ...(classroomId ? { id: classroomId } : { expiryReminderEnabled: true }) },
    select: { id: true, expiryReminderDays: true },
  });
  const today = toTaipeiDateKey(now);
  const result: ExpiryCandidate[] = [];
  for (const classroom of classrooms) {
    const cards = await prisma.studentCard.findMany({
      where: {
        ...LIVE_CARD,
        remainingSessions: { gt: 0 },
        expiryRemindedAt: null,
        validUntil: {
          gte: dateFromKey(today),
          lte: dateFromKey(addDaysToDateKey(today, days ?? classroom.expiryReminderDays)),
        },
        student: { classroomId: classroom.id, archivedAt: null, lineUserId: { not: null } },
      },
      orderBy: [{ validUntil: "asc" }, { id: "asc" }],
      select: {
        id: true,
        remainingSessions: true,
        validUntil: true,
        createdAt: true,
        card: { select: { name: true } },
        student: { select: { id: true, name: true, lineUserId: true } },
      },
    });
    const withApp = await lineUsersWithApp(cards.map((c) => c.student.lineUserId!));
    const byStudent = new Map<number, ExpiryCandidate>();
    const windowDays = days ?? classroom.expiryReminderDays;
    for (const c of cards) {
      // 本來就只能用幾天的卡，剛買就收到「快到期」很怪。
      if (keyFromDate(c.validUntil!) <= addDaysToDateKey(toTaipeiDateKey(c.createdAt), windowDays)) continue;
      const lineUserId = c.student.lineUserId!;
      // 用 Apple 登入的沒有 LINE，App 又收不到就沒辦法提醒。
      if (isAppleIdentity(lineUserId) && !withApp.has(lineUserId)) continue;
      const row: ExpiryCandidate = byStudent.get(c.student.id) ?? {
        studentId: c.student.id,
        studentName: c.student.name,
        classroomId: classroom.id,
        lineUserId,
        channel: withApp.has(lineUserId) ? "app" : "line",
        cards: [],
      };
      row.cards.push({
        id: c.id,
        name: c.card.name,
        remaining: c.remainingSessions,
        validUntil: keyFromDate(c.validUntil!),
      });
      byStudent.set(c.student.id, row);
    }
    result.push(...byStudent.values());
  }
  return result;
}

const monthDay = (key: string) => key.slice(5).split("-").map(Number).join("/");

/** 到期提醒：App 優先，送不到才走 LINE。送成功才記 `expiryRemindedAt`，每張卡只提醒一次。 */
export async function sendExpiryReminders(now: Date) {
  const candidates = await scanExpiringCards(now);
  let sent = 0;
  let failed = 0;
  for (const c of candidates) {
    const lines = c.cards.map((card) => `《${card.name}》剩 ${card.remaining} 堂，用到 ${monthDay(card.validUntil)}`);
    const byApp =
      c.channel === "app" &&
      (
        await pushToStudentApps([
          {
            lineUserId: c.lineUserId,
            studentId: c.studentId,
            title: "課卡快到期了",
            body: `${c.studentName}的${lines.join("、")}`,
            path: "/liff/cards",
          },
        ])
      ).size > 0;
    const ok = byApp || (await pushMessage(c.lineUserId, [buildExpiryReminderFlex({ name: c.studentName, lines })]));
    if (!ok) {
      failed += 1;
      continue;
    }
    await prisma.studentCard.updateMany({
      where: { id: { in: c.cards.map((card) => card.id) } },
      data: { expiryRemindedAt: now },
    });
    sent += 1;
  }
  return { scanned: candidates.length, sent, failed };
}
