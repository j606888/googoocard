-- 課卡使用期限（預設不限期）＋學生提醒的教室開關（預設都關）。
ALTER TABLE "Card" ADD COLUMN "validDays" INTEGER;
ALTER TABLE "StudentCard" ADD COLUMN "validUntil" DATE, ADD COLUMN "expiryRemindedAt" TIMESTAMP(3);
ALTER TABLE "Classroom" ADD COLUMN "renewalReminderEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "expiryReminderEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "expiryReminderDays" INTEGER NOT NULL DEFAULT 7,
ADD COLUMN "reminderCooldownDays" INTEGER NOT NULL DEFAULT 14;
