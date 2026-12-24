import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { ApiError, badRequest, notFound } from "@/lib/apiError";
import { parseLocationBook } from "@/lib/locationBookSchema";
import { isAdminRole } from "@/lib/roles";

/**
 * 代收轉交：老師幫忙收的錢（課卡、單堂、整期），最後要交給管錢的人（分部帳的 `ownerUserId`）。
 * `paidByUserId` 永遠是跟學生收錢的那個人；交出去之後另外記 `handedToUserId`／`handedAt`。
 */

/** 管錢的人：開了分部帳的分部，錢歸誰。同一個人管兩個分部只算一次。 */
export async function keeperIds(classroomId: number) {
  const locations = await prisma.location.findMany({ where: { classroomId }, select: { book: true } });
  return [...new Set(locations.flatMap((l) => parseLocationBook(l.book)?.ownerUserId ?? []))];
}

/** 誰能按「收到了」：管理員可以替每個管錢的人記，管錢的人自己只能記自己收到。 */
export const canReceiveFor = (keepers: number[], userId: number, role: string) =>
  isAdminRole(role) ? keepers : keepers.filter((id) => id === userId);

interface Actor {
  classroomId: number;
  userId: number;
  role: string;
}

export interface HandoverIds {
  studentCardIds: number[];
  dropInIds: number[];
  enrollmentIds: number[];
}

const payer = {
  isPaid: true,
  paidByUserId: true,
  paidBy: { select: { name: true } },
  handedToUserId: true,
} as const;

/** 三種錢攤成同一種列；有一個 id 不是這間教室的就整批 404。 */
async function findMoney(ids: HandoverIds, classroomId: number) {
  const [cards, dropIns, enrollments] = await Promise.all([
    prisma.studentCard.findMany({
      where: { id: { in: ids.studentCardIds }, student: { classroomId } },
      select: {
        id: true,
        studentId: true,
        origin: true,
        finalPrice: true,
        ...payer,
        card: { select: { name: true } },
        // 第一次用在哪個分部（跟結算單列出來的規則一樣）。
        attendanceRecords: {
          where: { lessonPeriod: { lesson: { locationId: { not: null } } } },
          orderBy: { lessonPeriod: { startTime: "asc" } },
          take: 1,
          select: { lessonPeriod: { select: { lesson: { select: { location: { select: { book: true } } } } } } },
        },
      },
    }),
    prisma.dropInCharge.findMany({
      where: { id: { in: ids.dropInIds }, attendanceRecord: { student: { classroomId } } },
      select: {
        id: true,
        amount: true,
        ...payer,
        attendanceRecord: {
          select: {
            id: true,
            studentId: true,
            lessonPeriod: { select: { lesson: { select: { name: true, location: { select: { book: true } } } } } },
          },
        },
      },
    }),
    prisma.lessonEnrollment.findMany({
      where: { id: { in: ids.enrollmentIds }, lesson: { classroomId } },
      select: {
        id: true,
        studentId: true,
        price: true,
        ...payer,
        lesson: { select: { name: true, location: { select: { book: true } } } },
      },
    }),
  ]);
  const wanted = [ids.studentCardIds, ids.dropInIds, ids.enrollmentIds].reduce((n, list) => n + new Set(list).size, 0);
  if (cards.length + dropIns.length + enrollments.length !== wanted) throw notFound("Payment");

  const row = (p: { isPaid: boolean; paidByUserId: number | null; paidBy: { name: string } | null; handedToUserId: number | null }) => ({
    isPaid: p.isPaid,
    paidByUserId: p.paidByUserId,
    collector: p.paidBy?.name ?? "沒記收款人",
    handedToUserId: p.handedToUserId,
  });
  return [
    ...cards.map((c) => ({
      ...row(c),
      kind: "card" as const,
      isPurchase: c.origin === "PURCHASE",
      /** 課卡不綁分部：這裡是第一次用的那個分部的帳主，沒用過是 null。 */
      keeperId: parseLocationBook(c.attendanceRecords[0]?.lessonPeriod.lesson.location?.book)?.ownerUserId ?? null,
      studentId: c.studentId,
      what: `${c.card.name}（$${c.finalPrice}）`,
      resourceType: "studentCard",
      resourceId: c.id,
    })),
    ...dropIns.map((d) => ({
      ...row(d),
      kind: "dropIn" as const,
      isPurchase: d.amount > 0,
      keeperId: parseLocationBook(d.attendanceRecord.lessonPeriod.lesson.location?.book)?.ownerUserId ?? null,
      studentId: d.attendanceRecord.studentId,
      what: `${d.attendanceRecord.lessonPeriod.lesson.name} 單堂（$${d.amount}）`,
      resourceType: "attendanceRecord",
      resourceId: d.attendanceRecord.id,
    })),
    ...enrollments.map((e) => ({
      ...row(e),
      kind: "enrollment" as const,
      isPurchase: e.price > 0,
      keeperId: parseLocationBook(e.lesson.location?.book)?.ownerUserId ?? null,
      studentId: e.studentId,
      what: `${e.lesson.name} 整期（$${e.price}）`,
      resourceType: "lessonEnrollment",
      resourceId: e.id,
    })),
  ];
}

const notAllowed = () => new ApiError(403, "NOT_MONEY_KEEPER", "Only an admin or the money keeper can do this");

/** 三張表一起改，回傳總共改到幾列。 */
async function setHanded(
  tx: Prisma.TransactionClient,
  ids: HandoverIds,
  onlyPending: boolean,
  data: { handedToUserId: number | null; handedAt: Date | null }
) {
  const pending = onlyPending ? { isPaid: true, handedToUserId: null } : {};
  const results = [
    await tx.studentCard.updateMany({ where: { id: { in: ids.studentCardIds }, ...pending }, data }),
    await tx.dropInCharge.updateMany({ where: { id: { in: ids.dropInIds }, ...pending }, data }),
    await tx.lessonEnrollment.updateMany({ where: { id: { in: ids.enrollmentIds }, ...pending }, data }),
  ];
  return results.reduce((n, r) => n + r.count, 0);
}

/**
 * 「收到了」。單堂、整期只能交給那門課的分部的帳主；課卡不綁分部，交給哪個帳主由按的人選。
 * 別的帳主收的課卡本來算他的分部，`fromOtherKeeper` = 按的人明確說「這筆算我這邊」、
 * 而且這張卡第一次就是用在他的分部，才收。
 */
export async function receiveMoney(
  { classroomId, userId, role }: Actor,
  ids: HandoverIds,
  toUserId: number,
  fromOtherKeeper = false
) {
  const keepers = await keeperIds(classroomId);
  if (!keepers.includes(toUserId)) throw badRequest("INVALID_RECEIVER");
  if (!canReceiveFor(keepers, userId, role).includes(toUserId)) throw notAllowed();
  const money = await findMoney(ids, classroomId);
  const ok = money.every((m) => {
    if (!m.isPurchase || !m.isPaid || m.handedToUserId !== null || m.paidByUserId === toUserId) return false;
    if (m.kind !== "card") return m.keeperId === toUserId;
    return !keepers.includes(m.paidByUserId ?? 0) || (fromOtherKeeper && m.keeperId === toUserId);
  });
  // 有人先按過了、或這筆根本不是代收：整批不寫，讓畫面重抓。
  if (!ok) throw badRequest("NOT_ON_BEHALF");
  const to = await prisma.user.findUniqueOrThrow({ where: { id: toUserId }, select: { name: true } });

  await prisma.$transaction(async (tx) => {
    const count = await setHanded(tx, ids, true, { handedToUserId: toUserId, handedAt: new Date() });
    if (count !== money.length) throw badRequest("NOT_ON_BEHALF");
    await tx.event.createMany({
      data: money.map((m) => ({
        title: "代收轉交",
        description: `${m.what}· ${m.collector} 代收，${to.name} 已收到`,
        studentId: m.studentId,
        resourceType: m.resourceType,
        resourceId: m.resourceId,
      })),
    });
  });
  return { ok: true };
}

export async function undoReceiveMoney({ classroomId, userId, role }: Actor, ids: HandoverIds) {
  const allowed = canReceiveFor(await keeperIds(classroomId), userId, role);
  const money = await findMoney(ids, classroomId);
  if (money.some((m) => m.handedToUserId === null)) throw badRequest("NOT_HANDED_OVER");
  if (!isAdminRole(role) && money.some((m) => !allowed.includes(m.handedToUserId!))) throw notAllowed();
  await prisma.$transaction(async (tx) => {
    await setHanded(tx, ids, false, { handedToUserId: null, handedAt: null });
    await tx.event.createMany({
      data: money.map((m) => ({
        title: "取消代收轉交",
        description: `${m.what}改回 ${m.collector} 代收、還沒轉交`,
        studentId: m.studentId,
        resourceType: m.resourceType,
        resourceId: m.resourceId,
      })),
    });
  });
  return { ok: true };
}
