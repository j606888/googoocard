-- 推播多三類＋每類改成「關／我的課／全教室」三段。
-- 列舉用重建而不是 ADD VALUE（本機 Postgres 10 不能在交易裡 ADD VALUE）。
ALTER TYPE "NotificationType" RENAME TO "NotificationType_old";
CREATE TYPE "NotificationType" AS ENUM ('UNPAID_CARD', 'NEEDS_RENEWAL', 'UNBOUND_ATTENDANCE', 'LESSON_START', 'ATTENDANCE_DUE', 'NEW_STUDENT', 'LESSON_ASSIGNED', 'ATTENDANCE_OVERDUE');
ALTER TABLE "NotificationPreference"
  ALTER COLUMN "type" TYPE "NotificationType" USING ("type"::text::"NotificationType");
DROP TYPE "NotificationType_old";

CREATE TYPE "NotificationScope" AS ENUM ('OFF', 'MINE', 'ALL');

-- enabled = false → OFF；enabled = true 就是「開」，刪掉回到依身分的預設。
ALTER TABLE "NotificationPreference" ADD COLUMN "scope" "NotificationScope";
UPDATE "NotificationPreference" SET "scope" = 'OFF' WHERE "enabled" = false;
DELETE FROM "NotificationPreference" WHERE "scope" IS NULL;
ALTER TABLE "NotificationPreference" ALTER COLUMN "scope" SET NOT NULL;
ALTER TABLE "NotificationPreference" DROP COLUMN "enabled";

-- AlterTable
ALTER TABLE "LessonPeriod" ADD COLUMN "overdueReminderSentAt" TIMESTAMP(3);
