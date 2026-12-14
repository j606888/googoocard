-- 「下課結帳」（CHECKOUT）：待確認收款＋出席沒有課卡合併成一種，下課時每堂推一則。
-- 列舉用重建而不是 ADD VALUE（本機 Postgres 10 不能在交易裡 ADD VALUE）；重建的型別當場就能用。
ALTER TYPE "NotificationType" RENAME TO "NotificationType_old";
CREATE TYPE "NotificationType" AS ENUM ('UNPAID_CARD', 'NEEDS_RENEWAL', 'UNBOUND_ATTENDANCE', 'LESSON_START', 'ATTENDANCE_DUE', 'NEW_STUDENT', 'LESSON_ASSIGNED', 'ATTENDANCE_OVERDUE', 'CHECKOUT');
ALTER TABLE "NotificationPreference"
  ALTER COLUMN "type" TYPE "NotificationType" USING ("type"::text::"NotificationType");
DROP TYPE "NotificationType_old";

-- AlterTable
ALTER TABLE "LessonPeriod" ADD COLUMN "checkoutReminderSentAt" TIMESTAMP(3);

-- 自己調過這兩類的人：合併後取範圍大的（沒調過的那一類當作新預設「我的課」），兩類都關的維持關。
-- 舊的兩列留著：migration 跑完到新程式上線之間，舊程式還會讀它們。
INSERT INTO "NotificationPreference" ("userId", "classroomId", "type", "scope", "updatedAt")
SELECT
  "userId",
  "classroomId",
  'CHECKOUT'::"NotificationType",
  (CASE
    WHEN bool_or("scope" = 'ALL') THEN 'ALL'
    WHEN count(*) = 2 AND bool_and("scope" = 'OFF') THEN 'OFF'
    ELSE 'MINE'
  END)::"NotificationScope",
  CURRENT_TIMESTAMP
FROM "NotificationPreference"
WHERE "type" IN ('UNPAID_CARD', 'UNBOUND_ATTENDANCE')
GROUP BY "userId", "classroomId";
