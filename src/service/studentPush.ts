import prisma from "@/lib/prisma";
import { outboundPushDisabled } from "@/lib/appEnv";
import { sendExpoPush } from "@/lib/expoPush";

export type StudentPush = {
  lineUserId: string;
  /** 點開通知後切到這位學生（哪一間教室）。 */
  studentId: number;
  title: string;
  body: string;
  /** App 的學生分頁，例如 /liff/checkin。 */
  path: string;
};

/** 這些 LINE 帳號裡，哪些有裝 App 而且開了通知。 */
export async function lineUsersWithApp(lineUserIds: string[]): Promise<Set<string>> {
  if (lineUserIds.length === 0) return new Set();
  const rows = await prisma.studentPushToken.findMany({
    where: { lineUserId: { in: lineUserIds } },
    select: { lineUserId: true },
  });
  return new Set(rows.map((r) => r.lineUserId));
}

/**
 * 推到學生的 App（不用 LINE 額度）。回傳真的有手機收下的 LINE userId，
 * 呼叫端用它決定要不要改走 LINE。**永遠不 throw**。
 */
export async function pushToStudentApps(pushes: StudentPush[]): Promise<Set<string>> {
  const delivered = new Set<string>();
  if (pushes.length === 0) return delivered;
  if (outboundPushDisabled()) {
    console.warn(`[push] staging: ${pushes.length} student push(es) not sent`);
    return delivered;
  }
  try {
    const tokens = await prisma.studentPushToken.findMany({
      where: { lineUserId: { in: pushes.map((p) => p.lineUserId) } },
      select: { id: true, lineUserId: true, token: true },
    });
    const sends = pushes.flatMap((push) =>
      tokens.filter((t) => t.lineUserId === push.lineUserId).map((t) => ({ push, token: t }))
    );
    if (sends.length === 0) return delivered;

    const tickets = await sendExpoPush(
      sends.map(({ push, token }) => ({
        to: token.token,
        title: push.title,
        body: push.body,
        sound: "default" as const,
        data: { audience: "student", studentId: push.studentId, path: push.path },
      }))
    );

    const dead: number[] = [];
    sends.forEach(({ push, token }, i) => {
      const ticket = tickets[i];
      if (ticket?.status === "ok") delivered.add(push.lineUserId);
      else if (ticket?.details?.error === "DeviceNotRegistered") dead.push(token.id);
    });
    if (dead.length > 0) await prisma.studentPushToken.deleteMany({ where: { id: { in: dead } } });
  } catch (error) {
    console.error("[push] student push failed", error);
  }
  return delivered;
}
