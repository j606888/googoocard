-- 推播類別從 TodoType 拆出 NotificationType（多了兩個排程提醒），既有的偏好原值轉過去。
-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('UNPAID_CARD', 'NEEDS_RENEWAL', 'UNBOUND_ATTENDANCE', 'LESSON_START', 'ATTENDANCE_DUE');

-- AlterTable：保留資料，不是 drop/add（唯一索引跟著欄位留著）
ALTER TABLE "NotificationPreference"
  ALTER COLUMN "type" TYPE "NotificationType" USING ("type"::text::"NotificationType");

-- AlterTable
ALTER TABLE "LessonPeriod" ADD COLUMN     "attendanceReminderSentAt" TIMESTAMP(3),
ADD COLUMN     "startReminderSentAt" TIMESTAMP(3);
