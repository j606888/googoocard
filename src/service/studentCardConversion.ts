import prisma from "@/lib/prisma";
import { refreshNeedsRenewalTag } from "@/service/studentTag";
import { nextCardSerial } from "@/service/studentCardSerial";
import { residualValueOf } from "@/domains/cardConversion";
import { latestValidUntil } from "@/lib/cardValidity";
import { formatCardSerial } from "@/lib/cardSerial";
import { ApiError } from "@/lib/apiError";

// 換算規則是純函式（前端預覽也要用），這裡 re-export 給既有的批次腳本。
export { residualValueOf };

// 課卡轉換的實際寫入邏輯，由 convert API route 與一次性批次腳本共用 —— 兩邊
// 語意必須完全一致，所以只有這一份實作。
//
// 沒有金流：新卡繼承舊卡的「剩餘價值」(單堂價 × 剩餘堂數)，並標記
// origin = CONVERSION 讓課卡營收統計把它排除，否則同一筆錢會被認列兩次。
// 每日營收 (finalPrice / totalSessions) 則照常攤提，所以整體營收守恆 ——
// 複習卡 3 堂折 1 堂時，那 1 堂會認列原本 3 堂的金額，這是刻意的。
//
// 呼叫端負責授權與 classroom scoping；這裡只做寫入。

export type ConversionSourceCard = {
  id: number;
  serialNumber: number;
  studentId: number;
  finalPrice: number;
  totalSessions: number;
  remainingSessions: number;
  note: string | null;
  /** 期限跟著價值走：轉換、合併不會讓卡多用幾天。 */
  validUntil: Date | null;
  card: { name: string };
};

export type ConversionTargetCard = {
  id: number;
  name: string;
  price: number;
  classroomId: number;
};

export function appendNote(existing: string | null, addition: string) {
  return existing ? `${existing}\n${addition}` : addition;
}

export async function performConversion({
  sourceCard,
  targetCard,
  sessions,
  note,
  actorUserId,
}: {
  sourceCard: ConversionSourceCard;
  targetCard: ConversionTargetCard;
  sessions: number;
  note?: string | null;
  actorUserId?: number | null;
}) {
  const residualValue = residualValueOf(sourceCard);
  const sourceSerial = formatCardSerial(sourceCard.serialNumber);
  const targetNote =
    typeof note === "string" && note.trim()
      ? note.trim()
      : `由 ${sourceSerial}「${sourceCard.card.name}」剩餘 ${sourceCard.remainingSessions} 堂轉換而來。`;

  const newStudentCard = await prisma.$transaction(async (tx) => {
    // 新卡的編號要先發出來，舊卡的備註才寫得出「已轉換為 #A0873」。
    const serialNumber = await nextCardSerial(tx, targetCard.classroomId);
    const targetSerial = formatCardSerial(serialNumber);

    const created = await tx.studentCard.create({
      data: {
        serialNumber,
        studentId: sourceCard.studentId,
        cardId: targetCard.id,
        basePrice: targetCard.price,
        finalPrice: residualValue,
        totalSessions: sessions,
        remainingSessions: sessions,
        purchaseSource: "STAFF",
        purchasedByUserId: actorUserId ?? null,
        origin: "CONVERSION",
        validUntil: sourceCard.validUntil,
        note: targetNote,
        // 轉換沒有金流，直接視為已付清，否則會跑進未付款催收清單。
        isPaid: true,
        paidAt: new Date(),
        paidByUserId: actorUserId ?? null,
      },
    });

    // 停用舊卡並留下轉換鏈。remainingSessions 刻意不歸零，跟一般停用一致，
    // 保留「當初剩幾堂」這個事實。
    await tx.studentCard.update({
      where: { id: sourceCard.id },
      data: {
        expiredAt: new Date(),
        convertedToId: created.id,
        note: appendNote(
          sourceCard.note,
          `已轉換為 ${targetSerial}「${targetCard.name}」${sessions} 堂（剩餘 ${sourceCard.remainingSessions} 堂），故停用。`
        ),
      },
    });

    await tx.event.create({
      data: {
        title: "課卡轉換",
        description: `${sourceSerial}「${sourceCard.card.name}」轉換為 ${targetSerial}「${targetCard.name}」${sessions} 堂`,
        studentId: sourceCard.studentId,
        resourceType: "studentCard",
        resourceId: created.id,
      },
    });

    return created;
  });

  await refreshNeedsRenewalTag(sourceCard.studentId, targetCard.classroomId);

  return newStudentCard;
}

export function defaultMergeNote(sourceCards: ConversionSourceCard[]) {
  const parts = sourceCards.map(
    (card) => `${formatCardSerial(card.serialNumber)}「${card.card.name}」剩 ${card.remainingSessions} 堂`
  );
  return `由 ${parts.join("、")}合併而來。`;
}

/**
 * 課卡合併：同一位學生好幾張卡各剩一點，加起來才夠扣（外師課一次扣 2 格、
 * 兩張卡各剩 1 堂）。不拆扣到兩張卡上（2026-10-29 定案），而是先把它們併成
 * 一張新卡再點名。
 *
 * 就是多對一的轉換：新卡 origin = CONVERSION、堂數 = 舊卡剩餘堂數加總、
 * finalPrice = 各舊卡剩餘價值加總，所以每日營收照常攤提、總額守恆；
 * 每張舊卡停用、convertedToId 指向新卡。
 *
 * 呼叫端負責授權、classroom scoping 與檢查（同一位學生、有效、已收款、有剩）。
 */
export async function performMerge({
  sourceCards,
  targetCard,
  note,
  actorUserId,
}: {
  sourceCards: ConversionSourceCard[];
  targetCard: ConversionTargetCard;
  note?: string | null;
  actorUserId?: number | null;
}) {
  const studentId = sourceCards[0].studentId;
  const sessions = sourceCards.reduce((sum, card) => sum + card.remainingSessions, 0);
  const value = sourceCards.reduce((sum, card) => sum + residualValueOf(card), 0);
  const sourceSerials = sourceCards.map((card) => formatCardSerial(card.serialNumber)).join("、");
  const targetNote = typeof note === "string" && note.trim() ? note.trim() : defaultMergeNote(sourceCards);

  const newStudentCard = await prisma.$transaction(async (tx) => {
    // 搶先把舊卡標結束：同一張卡同時被合併兩次，只有一次會成功。
    const now = new Date();
    const claimed = await tx.studentCard.updateMany({
      where: {
        id: { in: sourceCards.map((card) => card.id) },
        expiredAt: null,
        convertedToId: null,
        transferredToId: null,
      },
      data: { expiredAt: now },
    });
    // 丟錯讓整個 transaction rollback，已標結束的那幾張也會還原。
    if (claimed.count !== sourceCards.length) {
      throw new ApiError(409, "CARD_ALREADY_ENDED");
    }

    const serialNumber = await nextCardSerial(tx, targetCard.classroomId);
    const targetSerial = formatCardSerial(serialNumber);

    const created = await tx.studentCard.create({
      data: {
        serialNumber,
        studentId,
        cardId: targetCard.id,
        basePrice: targetCard.price,
        finalPrice: value,
        totalSessions: sessions,
        remainingSessions: sessions,
        purchaseSource: "STAFF",
        purchasedByUserId: actorUserId ?? null,
        origin: "CONVERSION",
        validUntil: latestValidUntil(sourceCards),
        note: targetNote,
        // 沒有金流（舊卡都收過錢了），直接視為已付清。
        isPaid: true,
        paidAt: now,
        paidByUserId: actorUserId ?? null,
      },
    });

    for (const card of sourceCards) {
      await tx.studentCard.update({
        where: { id: card.id },
        data: {
          convertedToId: created.id,
          note: appendNote(
            card.note,
            `已合併到 ${targetSerial}「${targetCard.name}」${sessions} 堂（這張剩 ${card.remainingSessions} 堂），故停用。`
          ),
        },
      });
    }

    await tx.event.create({
      data: {
        title: "課卡合併",
        description: `${sourceSerials} 合併為 ${targetSerial}「${targetCard.name}」${sessions} 堂`,
        studentId,
        resourceType: "studentCard",
        resourceId: created.id,
      },
    });

    return created;
  });

  await refreshNeedsRenewalTag(studentId, targetCard.classroomId);

  return newStudentCard;
}
