-- 「平常有課、今天還沒開」（USUAL_LESSON_UNOPENED）：開課前 1 小時提醒上次那堂的老師＋小幫手。
-- 列舉用重建而不是 ADD VALUE（本機 Postgres 10 不能在交易裡 ADD VALUE）；重建的型別當場就能用。
ALTER TYPE "NotificationType" RENAME TO "NotificationType_old";
CREATE TYPE "NotificationType" AS ENUM ('UNPAID_CARD', 'NEEDS_RENEWAL', 'UNBOUND_ATTENDANCE', 'LESSON_START', 'ATTENDANCE_DUE', 'NEW_STUDENT', 'LESSON_ASSIGNED', 'ATTENDANCE_OVERDUE', 'CHECKOUT', 'USUAL_LESSON_UNOPENED');
ALTER TABLE "NotificationPreference"
  ALTER COLUMN "type" TYPE "NotificationType" USING ("type"::text::"NotificationType");
DROP TYPE "NotificationType_old";
