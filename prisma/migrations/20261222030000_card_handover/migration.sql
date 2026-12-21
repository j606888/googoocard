-- 代收的課卡款項交給了誰、哪天交的（只加欄位，舊版程式照跑）
ALTER TABLE "StudentCard" ADD COLUMN "handedToUserId" INTEGER;
ALTER TABLE "StudentCard" ADD COLUMN "handedAt" TIMESTAMP(3);
ALTER TABLE "StudentCard" ADD CONSTRAINT "StudentCard_handedToUserId_fkey" FOREIGN KEY ("handedToUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
