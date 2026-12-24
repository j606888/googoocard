-- 學生自己在 LINE／App：按「我會去」、請假、報名整期。既有的都是老師登記的。
ALTER TABLE "PeriodBooking" ADD COLUMN "source" "AttendanceSource" NOT NULL DEFAULT 'TEACHER';
ALTER TABLE "PeriodLeave" ADD COLUMN "source" "AttendanceSource" NOT NULL DEFAULT 'TEACHER';
ALTER TABLE "LessonEnrollment" ADD COLUMN "source" "AttendanceSource" NOT NULL DEFAULT 'TEACHER';
ALTER TABLE "Lesson" ADD COLUMN "termSelfEnroll" BOOLEAN NOT NULL DEFAULT false;
