import prisma from "@/lib/prisma";
import { buildRenewalReminderFlex, pushMessage } from "@/lib/line";
import { isAppleIdentity } from "@/lib/studentIdentity";
import { lineUsersWithApp, pushToStudentApps } from "@/service/studentPush";
import { findExhaustedRenewableCard } from "@/service/studentTag";

/**
 * 最近這麼多天內有來上課的人才提醒。卡用完之後就沒再來的人（幾個月前離開的）
 * 突然收到「你的課卡用完囉」很怪——那種要不要追，留給老師在學生頁自己決定。
 */
export const RENEWAL_REMINDER_ACTIVE_DAYS = 30;

const NEEDS_RENEWAL_TAG = "Needs Renewal";

/**
 * 哪些教室會收到續卡推播，和同一位學生兩次推播的最小間隔（天）。開關在「教室設定 → 學生提醒」
 * （`Classroom.renewalReminderEnabled`，預設關），管理員自己開。
 */
async function reminderClassrooms(ids?: number[]): Promise<Map<number, number>> {
  const rows = await prisma.classroom.findMany({
    where: { deletedAt: null, ...(ids ? { id: { in: ids } } : { renewalReminderEnabled: true }) },
    select: { id: true, reminderCooldownDays: true },
  });
  return new Map(rows.map((r) => [r.id, r.reminderCooldownDays]));
}

export type RenewalCandidate = {
  studentId: number;
  studentName: string;
  classroomId: number;
  lineUserId: string;
  cardName: string;
  studentCardId: number;
  /** 最後一次上課（時段開始時間）。 */
  lastAttendedAt: Date;
  /** 有裝 App（而且開了通知）走 App，沒裝才走 LINE（會用到 LINE 的推播額度）。 */
  channel: "app" | "line";
};

/** 卡用完了、也綁了 LINE，但太久沒來所以這輪不推的人——只給 dry-run 看。 */
export type RenewalSkipped = {
  studentId: number;
  studentName: string;
  classroomId: number;
  cardName: string;
  lastAttendedAt: Date | null;
};

export type RenewalScan = { candidates: RenewalCandidate[]; inactive: RenewalSkipped[] };

/**
 * 這一輪該推播的名單（冷卻期內的已剔除）。dry-run 與實跑共用同一份判定。
 */
export async function collectRenewalCandidates(now: Date): Promise<RenewalCandidate[]> {
  return (await scanRenewalCandidates(now)).candidates;
}

/**
 * 名單＋因為太久沒來而略過的人。`classroomIds` 只給 dry-run 和設定頁的預覽用：
 * 還沒開之前先看「開了會推給誰」。
 */
export async function scanRenewalCandidates(
  now: Date,
  opts: { classroomIds?: number[] } = {},
): Promise<RenewalScan> {
  const cooldownDays = await reminderClassrooms(opts.classroomIds);
  if (cooldownDays.size === 0) return { candidates: [], inactive: [] };

  // 預篩：拿「Needs Renewal」tag 當索引。這個 tag 由 refreshNeedsRenewalTag()
  // 在點名／購卡／轉卡時維護，也就是所有會翻轉它的事件，所以拿來縮小範圍是準的；
  // 真正的判定留給下面的逐人複驗。
  // 封存的教室在 reminderClassrooms() 擋掉——cron 沒有 apiRoute 的 membership 檢查幫忙。
  const students = await prisma.student.findMany({
    where: {
      classroomId: { in: [...cooldownDays.keys()] },
      archivedAt: null,
      lineUserId: { not: null },
      studentTags: {
        some: { tag: { name: NEEDS_RENEWAL_TAG } },
      },
    },
    select: { id: true, name: true, classroomId: true, lineUserId: true },
  });
  if (students.length === 0) return { candidates: [], inactive: [] };

  // 冷卻：一次 groupBy 拿到每個人最後一次推播時間，不要在迴圈裡逐人查。
  const lastSent = await prisma.renewalReminder.groupBy({
    by: ["studentId"],
    where: { studentId: { in: students.map((s) => s.id) } },
    _max: { sentAt: true },
  });
  const lastSentAt = new Map(lastSent.map((r) => [r.studentId, r._max.sentAt]));
  const inCooldown = (student: { id: number; classroomId: number }) => {
    const sentAt = lastSentAt.get(student.id);
    return !!sentAt && now.getTime() - sentAt.getTime() < cooldownDays.get(student.classroomId)! * 24 * 60 * 60 * 1000;
  };

  // 每個人最後一次上課（已經開始的時段；預先排好的未來時段不算「來過」）。
  const attended = await prisma.attendanceRecord.findMany({
    where: {
      studentId: { in: students.map((s) => s.id) },
      lessonPeriod: { startTime: { lte: now } },
    },
    select: { studentId: true, lessonPeriod: { select: { startTime: true } } },
  });
  const lastAttended = new Map<number, Date>();
  for (const a of attended) {
    const prev = lastAttended.get(a.studentId);
    if (!prev || a.lessonPeriod.startTime > prev) lastAttended.set(a.studentId, a.lessonPeriod.startTime);
  }
  const activeStart = new Date(now.getTime() - RENEWAL_REMINDER_ACTIVE_DAYS * 24 * 60 * 60 * 1000);

  const withApp = await lineUsersWithApp(students.map((s) => s.lineUserId!));
  const candidates: RenewalCandidate[] = [];
  const inactive: RenewalSkipped[] = [];
  for (const student of students) {
    if (inCooldown(student)) continue;
    // 用 Apple 登入的沒有 LINE，App 又收不到就沒辦法提醒。
    if (isAppleIdentity(student.lineUserId) && !withApp.has(student.lineUserId!)) continue;
    // 複驗：擋掉 tag 漂移，順便拿到是哪一張卡用完（訊息與紀錄都要）。
    const card = await findExhaustedRenewableCard(student.id);
    if (!card) continue;
    // 到期停用的不是「堂數用完」，那種另外有到期提醒（cardExpiry.ts）。
    if (card.expiredAt && card.remainingSessions > 0) continue;
    const lastAttendedAt = lastAttended.get(student.id) ?? null;
    if (!lastAttendedAt || lastAttendedAt < activeStart) {
      inactive.push({
        studentId: student.id,
        studentName: student.name,
        classroomId: student.classroomId,
        cardName: card.card.name,
        lastAttendedAt,
      });
      continue;
    }
    candidates.push({
      studentId: student.id,
      studentName: student.name,
      classroomId: student.classroomId,
      lineUserId: student.lineUserId!,
      cardName: card.card.name,
      studentCardId: card.id,
      lastAttendedAt,
      channel: withApp.has(student.lineUserId!) ? "app" : "line",
    });
  }
  return { candidates, inactive };
}

export type RenewalReminderResult = {
  scanned: number;
  sent: number;
  failed: number;
  /** sent 裡面走 App 的；其餘是 LINE。 */
  viaApp: number;
};

/**
 * 推播並記錄。有裝 App 的走 App 推播，App 送不到（刪掉了、Expo 失敗）才改走 LINE，不會兩邊都收。
 * 送成功才寫 RenewalReminder——推失敗不該把
 * 冷卻期燒掉，下一輪還要再試。
 *
 * 已知取捨：`Student.lineUserId` 不是 unique，一個 LINE 帳號綁多位學生時會收到
 * 多則。這是對的——每則訊息指名的是哪一位學生要續卡。
 */
export async function sendRenewalReminders(now: Date): Promise<RenewalReminderResult> {
  const candidates = await collectRenewalCandidates(now);
  let sent = 0;
  let failed = 0;
  let viaApp = 0;

  for (const c of candidates) {
    const byApp =
      c.channel === "app" &&
      (
        await pushToStudentApps([
          {
            lineUserId: c.lineUserId,
            studentId: c.studentId,
            title: "課卡用完了",
            body: `${c.studentName}的《${c.cardName}》堂數用完了，點這裡看課卡方案`,
            path: "/liff/plans",
          },
        ])
      ).size > 0;
    const ok =
      byApp ||
      (await pushMessage(c.lineUserId, [
        buildRenewalReminderFlex({ name: c.studentName, cardName: c.cardName }),
      ]));
    if (!ok) {
      failed += 1;
      continue;
    }
    await prisma.renewalReminder.create({
      data: { studentId: c.studentId, studentCardId: c.studentCardId, sentAt: now },
    });
    sent += 1;
    if (byApp) viaApp += 1;
  }

  return { scanned: candidates.length, sent, failed, viaApp };
}
