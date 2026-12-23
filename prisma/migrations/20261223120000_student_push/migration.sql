-- AlterTable
ALTER TABLE "LessonPeriod" ADD COLUMN     "studentReminderSentAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "StudentPushToken" (
    "id" SERIAL NOT NULL,
    "lineUserId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudentPushToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StudentPushToken_token_key" ON "StudentPushToken"("token");

-- CreateIndex
CREATE INDEX "StudentPushToken_lineUserId_idx" ON "StudentPushToken"("lineUserId");
