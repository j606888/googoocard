import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { dateFromKey, usableOn } from "@/lib/cardValidity";
import { toTaipeiDateKey } from "@/lib/taipei-date";

/**
 * A student together with the cards that could be spent on one lesson, plus the
 * dance qualifications needed to judge practice cards (`canUseCard`).
 *
 * The `studentCards` here are only *candidates* — the WHERE below narrows to
 * cards the lesson accepts and that still have sessions left, but qualification
 * is a pure rule and stays out of SQL. Callers must still run `canUseCard`.
 */
export type StudentWithLessonCards = Prisma.StudentGetPayload<{
  include: {
    studentCards: {
      include: {
        card: true;
      };
    };
    danceQualifications: true;
  };
}>;

/**
 * Shared by the attendance engine (which deducts a session) and the lesson
 * roster endpoint (which only reports what is spendable).
 *
 * `classroomId` is required, not optional: without it a caller could pass
 * student ids from another classroom and have their cards read or deducted —
 * the route guards only prove the LESSON belongs to the caller, not the
 * students. See docs/roadmap.md P0-3.
 *
 * `sessionsNeeded` = the lesson's `sessionsPerAttendance`: a card with fewer
 * sessions left can't pay for one attendance (no splitting across cards — the
 * student buys a new card instead).
 *
 * `periodStart` = the class being recorded. Pass it when attendance may be taken
 * late: a card that lapsed since then still pays for a class on or before its
 * last valid day (`usableOn`).
 */
export async function fetchStudentsWithValidCards(
  studentIds: number[],
  validCardIds: number[],
  classroomId: number,
  sessionsNeeded = 1,
  periodStart?: Date
): Promise<StudentWithLessonCards[]> {
  const onDate = periodStart ? toTaipeiDateKey(periodStart) : null;
  const students = await prisma.student.findMany({
    where: {
      id: { in: studentIds },
      classroomId,
    },
    include: {
      studentCards: {
        where: {
          cardId: { in: validCardIds },
          remainingSessions: { gte: Math.max(1, sessionsNeeded) },
          ...(onDate
            ? { OR: [{ expiredAt: null }, { validUntil: { gte: dateFromKey(onDate) } }] }
            : { expiredAt: null }),
        },
        include: {
          card: true,
        },
      },
      danceQualifications: true,
    },
  });
  if (!onDate) return students;
  return students.map((s) => ({ ...s, studentCards: s.studentCards.filter((c) => usableOn(c, onDate)) }));
}
