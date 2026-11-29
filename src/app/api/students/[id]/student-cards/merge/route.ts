import prisma from "@/lib/prisma";
import { apiRoute, parseId, parseBody } from "@/lib/apiRoute";
import { ApiError, badRequest, notFound } from "@/lib/apiError";
import { mergeStudentCardsSchema } from "@/lib/schemas";
import { canBuyCard, toDanceLevels } from "@/domains/qualification";
import { performMerge } from "@/service/studentCardConversion";

// 課卡合併 — 同一位學生幾張卡各剩一點，併成一張新卡（例：外師課一次扣 2 格，
// Zouk 8堂剩 1 ＋ Zouk單堂剩 1 → Zouk 8堂 2 堂）。新卡的卡種只能挑其中一張舊卡的。
//
// 這支只負責驗證與授權；寫入在 performMerge（src/service/studentCardConversion.ts）。
type Params = { id: string };

export const POST = apiRoute<Params>(async ({ request, params, userId, classroomId }) => {
  const studentId = parseId(params.id, "student id");
  const { studentCardIds, targetCardId, note } = await parseBody(request, mergeStudentCardsSchema);
  const ids = [...new Set(studentCardIds)];
  if (ids.length < 2) throw badRequest("NEED_TWO_CARDS", "Pick at least two cards to merge");

  const student = await prisma.student.findFirst({ where: { id: studentId, classroomId } });
  if (!student) throw notFound("Student");

  const sourceCards = await prisma.studentCard.findMany({
    where: { id: { in: ids }, studentId },
    include: { card: true },
    orderBy: { serialNumber: "asc" },
  });
  // 別的學生、別的教室的卡一律當作不存在。
  if (sourceCards.length !== ids.length) throw notFound("Student card");

  for (const card of sourceCards) {
    if (card.expiredAt || card.convertedToId || card.transferredToId) {
      throw badRequest("CARD_EXPIRED", "Student card already ended");
    }
    if (card.remainingSessions <= 0) {
      throw badRequest("CARD_NO_SESSIONS", "Student card has no remaining sessions");
    }
    // 新卡一律視為已付清；未付款的卡併進去，那筆欠款就消失了。
    if (!card.isPaid) {
      throw badRequest("CARD_UNPAID", "Student card must be paid before merging");
    }
    // 體驗卡是 $0 的試上名額，不拿來湊堂數。
    if (card.card.isTrial) {
      throw badRequest("CARD_TRIAL", "Trial cards cannot be merged");
    }
  }

  const targetSource = sourceCards.find((card) => card.cardId === targetCardId);
  if (!targetSource) {
    throw badRequest("TARGET_NOT_IN_SOURCES", "The new card must be one of the merged cards' types");
  }
  const targetCard = targetSource.card;

  // 併成複習卡時照購買規則檢查資格 — 不能用合併繞過。
  if (targetCard.isPracticeCard) {
    const qualifications = await prisma.studentDanceQualification.findMany({ where: { studentId } });
    const decision = canBuyCard(targetCard, toDanceLevels(qualifications));
    if (!decision.allowed) {
      throw decision.reason === "NOT_QUALIFIED"
        ? new ApiError(403, "STUDENT_NOT_QUALIFIED")
        : new ApiError(422, "CARD_MISSING_DANCE_TYPE");
    }
  }

  return performMerge({
    sourceCards,
    targetCard: { id: targetCard.id, name: targetCard.name, price: targetCard.price, classroomId },
    note,
    actorUserId: userId,
  });
});
