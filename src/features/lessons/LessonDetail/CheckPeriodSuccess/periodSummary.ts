import { formatCardSerial } from "@/lib/cardSerial";
import { dropInLabel } from "@/lib/dropInOptions";

/** 下課結帳頁（原點名完成頁）的純推導：這堂要收誰的錢、該提醒誰續卡。 */

type SummaryRecord = {
  studentId: number;
  studentName: string;
  studentAvatarUrl: string;
  cardName?: string | null;
  remainingSessions?: number | null;
  studentCardId?: number;
  cardSerialNumber?: number;
  cardUnpaidAmount?: number;
  dropIn?: { id: number; amount: number; optionName: string | null; isPaid: boolean } | null;
  enrollment?: { id: number; price: number; isPaid: boolean } | null;
};

export interface RenewalCandidate {
  studentId: number;
  studentName: string;
  studentAvatarUrl: string;
  cardName: string;
  /** 扣完這堂剩幾堂：0 = 這堂用完了，1 = 只剩 1 堂。 */
  remaining: number;
}

/**
 * 這堂扣完剩 0 或 1 堂的人——趁人還在教室，下課前提醒續卡。
 * `remainingSessions` 是課卡**現在**的剩餘數，所以只有最近點名的那一堂（`isLatest`）才能列；
 * 回頭看舊時段時他可能早就續了。付單堂的不算。用完的排前面。
 */
export const renewalCandidates = (records: SummaryRecord[], isLatest: boolean): RenewalCandidate[] =>
  isLatest
    ? records
        .filter(
          (record) =>
            record.cardName &&
            !record.dropIn &&
            (record.remainingSessions === 0 || record.remainingSessions === 1)
        )
        .map(({ studentId, studentName, studentAvatarUrl, cardName, remainingSessions }) => ({
          studentId,
          studentName,
          studentAvatarUrl,
          cardName: cardName!,
          remaining: remainingSessions!,
        }))
        .sort((a, b) => a.remaining - b.remaining)
    : [];

/** 「進階6堂這堂用完了」「進階6堂只剩 1 堂」 */
export const renewalNote = ({ cardName, remaining }: Pick<RenewalCandidate, "cardName" | "remaining">) =>
  remaining <= 0 ? `${cardName}這堂用完了` : `${cardName}只剩 ${remaining} 堂`;

/** 這堂來的人裡一筆還沒收的錢：未付的課卡、未付的單堂、未付的整期。 */
export type Due = {
  key: string;
  studentId: number;
  studentName: string;
  studentAvatarUrl: string;
  /** 「進階單堂 #A0421」「單堂付費」「整期」 */
  what: string;
  amount: number;
  target:
    | { kind: "card"; studentCardId: number }
    | { kind: "dropIn"; chargeId: number }
    | { kind: "enrollment"; enrollmentId: number };
};

/**
 * 「要收的錢」：照點名紀錄的順序。一個時段一位學生只有一筆出席，所以一人最多一列；
 * 他別堂課欠的不在這裡（那是收款頁的事）。
 */
export const duesOf = (records: SummaryRecord[]): Due[] =>
  records.flatMap((record): Due[] => {
    const who = {
      studentId: record.studentId,
      studentName: record.studentName,
      studentAvatarUrl: record.studentAvatarUrl,
    };
    if (record.dropIn) {
      return record.dropIn.isPaid
        ? []
        : [
            {
              ...who,
              key: `d${record.dropIn.id}`,
              what: record.dropIn.optionName ? dropInLabel(record.dropIn.optionName) : "單堂付費",
              amount: record.dropIn.amount,
              target: { kind: "dropIn", chargeId: record.dropIn.id },
            },
          ];
    }
    if (record.enrollment) {
      return record.enrollment.isPaid
        ? []
        : [
            {
              ...who,
              key: `e${record.enrollment.id}`,
              what: "整期",
              amount: record.enrollment.price,
              target: { kind: "enrollment", enrollmentId: record.enrollment.id },
            },
          ];
    }
    if (record.cardName && record.studentCardId && (record.cardUnpaidAmount ?? 0) > 0) {
      return [
        {
          ...who,
          key: `c${record.studentCardId}`,
          what: `${record.cardName}${record.cardSerialNumber ? ` ${formatCardSerial(record.cardSerialNumber)}` : ""}`,
          amount: record.cardUnpaidAmount!,
          target: { kind: "card", studentCardId: record.studentCardId },
        },
      ];
    }
    return [];
  });
