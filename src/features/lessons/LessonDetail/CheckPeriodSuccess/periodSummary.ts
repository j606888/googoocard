/** 點名完成頁的純推導：下課前該提醒誰續卡。 */

export interface RenewalCandidate {
  studentId: number;
  studentName: string;
  studentAvatarUrl: string;
  cardName: string;
}

/**
 * 這堂扣完剩 0 堂的人——下課前提醒續卡。
 * `remainingSessions` 是課卡**現在**的剩餘數，所以只有最近點名的那一堂（`isLatest`）才能列；
 * 回頭看舊時段時他可能早就續了。付單堂的不算。
 */
export const renewalCandidates = (
  records: {
    studentId: number;
    studentName: string;
    studentAvatarUrl: string;
    cardName?: string | null;
    remainingSessions?: number | null;
    dropIn?: unknown;
  }[],
  isLatest: boolean
): RenewalCandidate[] =>
  isLatest
    ? records
        .filter((record) => record.cardName && !record.dropIn && record.remainingSessions === 0)
        .map(({ studentId, studentName, studentAvatarUrl, cardName }) => ({
          studentId,
          studentName,
          studentAvatarUrl,
          cardName: cardName!,
        }))
    : [];
