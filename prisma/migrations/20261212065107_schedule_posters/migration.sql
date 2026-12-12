-- CreateTable
CREATE TABLE "SchedulePoster" (
    "id" SERIAL NOT NULL,
    "classroomId" INTEGER NOT NULL,
    "month" TEXT NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SchedulePoster_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SchedulePoster_classroomId_month_key" ON "SchedulePoster"("classroomId", "month");

-- AddForeignKey
ALTER TABLE "SchedulePoster" ADD CONSTRAINT "SchedulePoster_classroomId_fkey" FOREIGN KEY ("classroomId") REFERENCES "Classroom"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
