-- 當日結算單（鎖住的快照）＋單堂、整期的代收轉交。只加表和欄位，不動既有資料。
CREATE TABLE "DaySettlement" (
    "id" SERIAL NOT NULL,
    "locationId" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "snapshot" JSONB NOT NULL,
    "lockedByUserId" INTEGER,
    "lockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DaySettlement_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DaySettlement_locationId_date_key" ON "DaySettlement"("locationId", "date");
ALTER TABLE "DaySettlement" ADD CONSTRAINT "DaySettlement_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DaySettlement" ADD CONSTRAINT "DaySettlement_lockedByUserId_fkey" FOREIGN KEY ("lockedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "DropInCharge" ADD COLUMN "handedToUserId" INTEGER, ADD COLUMN "handedAt" TIMESTAMP(3);
ALTER TABLE "DropInCharge" ADD CONSTRAINT "DropInCharge_handedToUserId_fkey" FOREIGN KEY ("handedToUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "LessonEnrollment" ADD COLUMN "handedToUserId" INTEGER, ADD COLUMN "handedAt" TIMESTAMP(3);
ALTER TABLE "LessonEnrollment" ADD CONSTRAINT "LessonEnrollment_handedToUserId_fkey" FOREIGN KEY ("handedToUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
