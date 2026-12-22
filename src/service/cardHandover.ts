import prisma from "@/lib/prisma";
import { ApiError, badRequest, notFound } from "@/lib/apiError";
import { parseLocationBook } from "@/lib/locationBookSchema";
import { isAdminRole } from "@/lib/roles";

/**
 * 代收轉交：老師幫忙收的課卡錢，最後要交給管錢的人（分部帳的 `ownerUserId`）。
 * `paidByUserId` 永遠是跟學生收錢的那個人；交出去之後另外記 `handedToUserId`／`handedAt`。
 */

/** 管錢的人：開了分部帳的分部，錢歸誰。同一個人管兩個分部只算一次。 */
async function keeperIds(classroomId: number) {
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

async function findCards(ids: number[], classroomId: number) {
  const cards = await prisma.studentCard.findMany({
    where: { id: { in: ids }, student: { classroomId } },
    select: {
      id: true,
      studentId: true,
      origin: true,
      isPaid: true,
      finalPrice: true,
      paidByUserId: true,
      paidBy: { select: { name: true } },
      handedToUserId: true,
      card: { select: { name: true } },
    },
  });
  if (cards.length !== new Set(ids).size) throw notFound("Student card");
  return cards;
}

const notAllowed = () => new ApiError(403, "NOT_MONEY_KEEPER", "Only an admin or the money keeper can do this");

export async function receiveCards({ classroomId, userId, role }: Actor, ids: number[], toUserId: number) {
  const keepers = await keeperIds(classroomId);
  if (!keepers.includes(toUserId)) throw badRequest("INVALID_RECEIVER");
  if (!canReceiveFor(keepers, userId, role).includes(toUserId)) throw notAllowed();
  const cards = await findCards(ids, classroomId);
  const ok = cards.every(
    (c) => c.origin === "PURCHASE" && c.isPaid && c.handedToUserId === null && !keepers.includes(c.paidByUserId ?? 0)
  );
  // 有人先按過了、或這張根本不是代收：整批不寫，讓畫面重抓。
  if (!ok) throw badRequest("NOT_ON_BEHALF");
  const to = await prisma.user.findUniqueOrThrow({ where: { id: toUserId }, select: { name: true } });

  await prisma.$transaction(async (tx) => {
    const { count } = await tx.studentCard.updateMany({
      where: { id: { in: cards.map((c) => c.id) }, isPaid: true, handedToUserId: null },
      data: { handedToUserId: toUserId, handedAt: new Date() },
    });
    if (count !== cards.length) throw badRequest("NOT_ON_BEHALF");
    await tx.event.createMany({
      data: cards.map((c) => ({
        title: "代收轉交",
        description: `${c.card.name}（$${c.finalPrice}）· ${c.paidBy?.name ?? "沒記收款人"} 代收，${to.name} 已收到`,
        studentId: c.studentId,
        resourceType: "studentCard",
        resourceId: c.id,
      })),
    });
  });
  return { ok: true };
}

export async function undoReceiveCards({ classroomId, userId, role }: Actor, ids: number[]) {
  const allowed = canReceiveFor(await keeperIds(classroomId), userId, role);
  const cards = await findCards(ids, classroomId);
  if (cards.some((c) => c.handedToUserId === null)) throw badRequest("NOT_HANDED_OVER");
  if (!isAdminRole(role) && cards.some((c) => !allowed.includes(c.handedToUserId!))) throw notAllowed();
  await prisma.$transaction([
    prisma.studentCard.updateMany({
      where: { id: { in: cards.map((c) => c.id) } },
      data: { handedToUserId: null, handedAt: null },
    }),
    prisma.event.createMany({
      data: cards.map((c) => ({
        title: "取消代收轉交",
        description: `${c.card.name}（$${c.finalPrice}）改回 ${c.paidBy?.name ?? "沒記收款人"} 代收、還沒轉交`,
        studentId: c.studentId,
        resourceType: "studentCard",
        resourceId: c.id,
      })),
    }),
  ]);
  return { ok: true };
}
