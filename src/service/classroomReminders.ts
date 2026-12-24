import type { z } from "zod";
import prisma from "@/lib/prisma";
import type { reminderSettingsSchema } from "@/lib/schemas";
import { scanExpiringCards } from "@/service/cardExpiry";
import { scanRenewalCandidates } from "@/service/renewalReminder";

const select = {
  renewalReminderEnabled: true,
  reminderCooldownDays: true,
  expiryReminderEnabled: true,
  expiryReminderDays: true,
} as const;

/**
 * 教室設定 → 學生提醒：兩種推播的開關，加上「現在開會發給誰」。名單跟排程用同一份判定，
 * 開之前就看得到；不管開關目前是開是關都照這間教室算。
 */
export async function getReminderSettings(classroomId: number, now = new Date()) {
  const settings = await prisma.classroom.findUniqueOrThrow({ where: { id: classroomId }, select });
  const [renewal, expiry, limitedCards] = await Promise.all([
    scanRenewalCandidates(now, { classroomIds: [classroomId] }),
    scanExpiringCards(now, classroomId, settings.expiryReminderDays),
    prisma.card.count({ where: { classroomId, expiredAt: null, validDays: { not: null } } }),
  ]);
  return {
    settings,
    /** 有幾種在賣的課卡設了期限——都沒有的話到期提醒開了也沒事做。 */
    limitedCards,
    renewal: renewal.candidates.map((c) => ({ studentId: c.studentId, name: c.studentName, detail: c.cardName, channel: c.channel })),
    expiry: expiry.map((c) => ({
      studentId: c.studentId,
      name: c.studentName,
      detail: c.cards.map((card) => `${card.name} 剩 ${card.remaining} 堂`).join("、"),
      channel: c.channel,
    })),
  };
}

export async function updateReminderSettings(classroomId: number, input: z.infer<typeof reminderSettingsSchema>) {
  return prisma.classroom.update({ where: { id: classroomId }, data: input, select });
}
