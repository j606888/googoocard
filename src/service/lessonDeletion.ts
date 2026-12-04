import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { ApiError } from "@/lib/apiError";

/**
 * 刪除課程只給「開錯了」用：沒有人上過、沒點過名、沒有整期報名的課才刪得掉，
 * 還沒上的時段（和上面的預計會來）跟著一起刪。上過的課請用「結束課程」。
 */
export type LessonDeletionCheck = {
  canDelete: boolean;
  periodCount: number;
  /** 登記了預計會來的人數（同一個人好幾堂只算一次）。 */
  bookedStudentCount: number;
  enrollmentCount: number;
  /** 點過名的時段：要先重置。 */
  takenPeriodCount: number;
  /** 還沒點名、但已經有人簽到的時段：要先點名再重置，卡才會退。 */
  checkedInPeriodCount: number;
};

export async function checkLessonDeletion(
  lessonId: number,
  db: Prisma.TransactionClient = prisma
): Promise<LessonDeletionCheck> {
  const periods = await db.lessonPeriod.findMany({
    where: { lessonId },
    select: {
      attendanceTakenAt: true,
      bookings: { select: { studentId: true } },
      _count: { select: { attendanceRecords: true } },
    },
  });
  const enrollmentCount = await db.lessonEnrollment.count({ where: { lessonId } });
  const takenPeriodCount = periods.filter((p) => p.attendanceTakenAt !== null).length;
  const checkedInPeriodCount = periods.filter(
    (p) => p.attendanceTakenAt === null && p._count.attendanceRecords > 0
  ).length;

  return {
    canDelete: enrollmentCount === 0 && takenPeriodCount === 0 && checkedInPeriodCount === 0,
    periodCount: periods.length,
    bookedStudentCount: new Set(periods.flatMap((p) => p.bookings.map((b) => b.studentId))).size,
    enrollmentCount,
    takenPeriodCount,
    checkedInPeriodCount,
  };
}

const inUse = () => new ApiError(409, "LESSON_IN_USE");

/** 呼叫端要先確認這門課屬於目前教室。 */
export async function deleteLesson(lessonId: number) {
  try {
    await prisma.$transaction(async (tx) => {
      if (!(await checkLessonDeletion(lessonId, tx)).canDelete) throw inUse();

      await tx.lessonTeacher.deleteMany({ where: { lessonId } });
      await tx.lessonAssistant.deleteMany({ where: { lessonId } });
      await tx.lessonCard.deleteMany({ where: { lessonId } });
      await tx.lessonStudent.deleteMany({ where: { lessonId } });
      // 出席與報名刻意不刪：檢查之後才有人簽到／報名的話，外鍵會擋下來、整筆退回。
      await tx.lessonPeriod.deleteMany({ where: { lessonId, attendanceTakenAt: null } });
      await tx.lesson.delete({ where: { id: lessonId } });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") throw inUse();
    throw error;
  }
}
