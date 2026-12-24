import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { decodeAuthToken } from "@/lib/auth";
import { findLessonInClassroom } from "@/lib/authz";
import { usableOn } from "@/lib/cardValidity";
import { toTaipeiDateKey } from "@/lib/taipei-date";
import { takeAttendanceSchema } from "@/lib/schemas";
import {
  takeAttendance,
  CardExhaustedError,
  updateAttendance,
} from "@/domains/attendance/attendance.service";
import {
  canUseCard,
  toDanceLevels,
  cardMatchesLesson,
  isQualified,
  requiredDanceStyleFor,
  requiredLevelFor,
} from "@/domains/qualification";

type LessonWithCards = Prisma.LessonGetPayload<{
  include: {
    danceStyle: true;
    cards: {
      include: {
        card: true,
      },
    };
  };
}>;

type StudentWithCards = Prisma.StudentGetPayload<{
  include: {
    studentCards: {
      include: {
        card: true;
      };
    };
    danceQualifications: true;
  };
}>;

const UNCHECK_TYPE = {
  NO_CARD: "no_card",
  NO_PRACTICE_CARD: "no_practice_card",
  MULTIPLE_CARDS: "multiple_cards",
  NOT_CHECKED: "not_checked",
  NOT_QUALIFIED: "not_qualified",
};

const ATTENDANCE_REASON = {
  PRACTICE_PRIORITY: "PRACTICE_PRIORITY",
} as const;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; periodId: string }> }
) {
  const { id, periodId } = await params;
  const { classroomId } = await decodeAuthToken();

  // POST/PUT here were scoped in commit 00cf407; GET was left unauthenticated,
  // exposing any period's attendance roster by incrementing the period id.
  const scopedLesson = await findLessonInClassroom(parseInt(id), classroomId);
  if (!scopedLesson) {
    return NextResponse.json({ error: "Lesson not found" }, { status: 404 });
  }

  const lessonPeriod = await prisma.lessonPeriod.findUnique({
    // Bind the period to the lesson too — otherwise a period id from another
    // classroom's lesson would still resolve.
    where: { id: parseInt(periodId), lessonId: scopedLesson.id },
    include: {
      attendanceRecords: {
        include: {
          student: {
            include: {
              studentCards: {
                where: {
                  remainingSessions: {
                    gt: 0,
                  },
                },
                include: {
                  card: true,
                },
              },
              danceQualifications: true,
            },
          },
          studentCard: {
            include: {
              card: true,
            },
          },
          dropInCharge: {
            select: { id: true, amount: true, optionName: true, isPaid: true, paymentMethod: true },
          },
          enrollment: { select: { id: true, price: true, sessions: true, isPaid: true } },
        },
      },
    },
  });

  if (!lessonPeriod) {
    return NextResponse.json(
      { error: "Lesson period not found" },
      { status: 404 }
    );
  }

  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonPeriod.lessonId },
    include: {
      danceStyle: true,
      cards: {
        include: {
          card: true,
        },
      }
    },
  });

  if (!lesson) {
    return NextResponse.json({ error: "Lesson not found" }, { status: 404 });
  }

  const attendanceRecords = lessonPeriod?.attendanceRecords.map((record) => {
    const studentCard = record.studentCard;
    let studentCardData = {};

    if (record.enrollment) {
      // 整期：不扣卡，收入照整期每堂攤（這堂有沒有來都算，見 termEnrollment）。
      studentCardData = {
        enrollment: { id: record.enrollment.id, price: record.enrollment.price, isPaid: record.enrollment.isPaid },
        income: record.enrollment.price / record.enrollment.sessions,
      };
    } else if (record.dropInCharge) {
      studentCardData = {
        dropIn: record.dropInCharge,
        income: record.dropInCharge.amount,
      };
    } else if (studentCard) {
      studentCardData = {
        cardId: studentCard.cardId,
        cardName: studentCard.card.name,
        // 下課結帳要當場收這張卡的錢、分得出是哪一張。
        studentCardId: studentCard.id,
        cardSerialNumber: studentCard.serialNumber,
        cardTotalSessions: studentCard.totalSessions,
        cardUnpaidAmount: studentCard.isPaid ? 0 : studentCard.finalPrice,
        remainingSessions: studentCard.remainingSessions,
        income: (studentCard.finalPrice / studentCard.totalSessions) * record.sessionsUsed,
      };
    } else {
      const { uncheckedType, recommendedStudentCardId, reason } =
        findUncheckedType(lesson, record.student, toTaipeiDateKey(lessonPeriod.startTime));
      studentCardData = {
        uncheckedType,
        recommendedStudentCardId,
        reason,
      };
    }

    return {
      studentId: record.studentId,
      studentAvatarUrl: record.student.avatarUrl,
      studentName: record.student.name,
      source: record.source,
      // 今天頁「剛簽到」照這個排（自助簽到就是學生按下去的時間）。
      checkedInAt: record.createdAt,
      studentNote: record.studentNote,
      sessionsUsed: record.sessionsUsed,
      ...studentCardData,
    };
  });

  return NextResponse.json(attendanceRecords);
}

function findUncheckedType(lesson: LessonWithCards, student: StudentWithCards, dateKey: string) {
  const matchedCards = getMatchedCards(lesson, student, dateKey);
  const shouldForcePracticePriority = shouldUsePracticePriority(lesson, student);
  const practicePriorityCard = getPracticePriorityCard(lesson, student, matchedCards);

  if (practicePriorityCard) {
    return {
      uncheckedType: UNCHECK_TYPE.MULTIPLE_CARDS,
      recommendedStudentCardId: practicePriorityCard.id,
      reason: ATTENDANCE_REASON.PRACTICE_PRIORITY,
    };
  }

  if (matchedCards.length === 0) {
    return {
      uncheckedType: UNCHECK_TYPE.NO_CARD,
      recommendedStudentCardId: null,
      reason: null,
    };
  }

  if (shouldForcePracticePriority) {
    return {
      uncheckedType: UNCHECK_TYPE.NO_PRACTICE_CARD,
      recommendedStudentCardId: null,
      reason: null,
    };
  }

  // Exclude practice cards the student can't use (not qualified, or wrong
  // dance type) so the classification matches what selectStudentCard would
  // actually pick — see attendance.service.ts.
  const qualifications = getQualifications(student);
  const usableCards = matchedCards.filter((studentCard) =>
    canUseCard(studentCard.card, qualifications, lesson)
  );

  if (usableCards.length === 0) {
    // Every matched card is an unusable practice card.
    return {
      uncheckedType: UNCHECK_TYPE.NOT_QUALIFIED,
      recommendedStudentCardId: null,
      reason: null,
    };
  }

  if (usableCards.length === 1) {
    return {
      uncheckedType: UNCHECK_TYPE.NOT_CHECKED,
      recommendedStudentCardId: usableCards[0].id,
      reason: null,
    };
  }

  const recommendedCard = getRecommendedStudentCard(usableCards);
  return {
    uncheckedType: UNCHECK_TYPE.MULTIPLE_CARDS,
    recommendedStudentCardId: recommendedCard?.id ?? null,
    reason: null,
  };
}

function getQualifications(student: StudentWithCards) {
  return toDanceLevels(student.danceQualifications);
}

function shouldUsePracticePriority(lesson: LessonWithCards, student: StudentWithCards) {
  const qualifications = getQualifications(student);

  // Practice priority applies when the lesson accepts a practice card the
  // student is qualified to use at this lesson's level.
  return lesson.cards.some(({ card }) => {
    if (!card.isPracticeCard || !cardMatchesLesson(card, lesson.danceStyleId)) {
      return false;
    }
    const required = requiredDanceStyleFor(card, lesson);
    return required !== null && isQualified(qualifications, required, requiredLevelFor(lesson));
  });
}

function getMatchedCards(lesson: LessonWithCards, student: StudentWithCards, dateKey: string) {
  return student.studentCards.filter(
    (studentCard) =>
      // 一次扣不只一格的課（外師課）：剩餘不夠扣的卡不算。
      studentCard.remainingSessions >= lesson.sessionsPerAttendance &&
      usableOn(studentCard, dateKey) &&
      lesson.cards.some((lessonCard) => lessonCard.cardId === studentCard.cardId)
  );
}

function getPracticePriorityCard(
  lesson: LessonWithCards,
  student: StudentWithCards,
  matchedCards: StudentWithCards["studentCards"]
) {
  const qualifications = getQualifications(student);
  const practiceCards = matchedCards.filter(
    (studentCard) =>
      studentCard.card.isPracticeCard &&
      canUseCard(studentCard.card, qualifications, lesson)
  );
  return getRecommendedStudentCard(practiceCards) ?? null;
}

function getRecommendedStudentCard(cards: StudentWithCards["studentCards"]) {
  if (cards.length === 0) {
    return null;
  }

  return [...cards].sort((a, b) => {
    if (a.remainingSessions !== b.remainingSessions) {
      return a.remainingSessions - b.remainingSessions;
    }

    if (a.validUntil && b.validUntil && a.validUntil.getTime() !== b.validUntil.getTime()) {
      return a.validUntil.getTime() - b.validUntil.getTime();
    }

    if (a.validUntil && !b.validUntil) {
      return -1;
    }

    if (b.validUntil && !a.validUntil) {
      return 1;
    }

    return a.id - b.id;
  })[0];
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; periodId: string }> }
) {
  try {
    const { id, periodId } = await params;
    const { classroomId } = await decodeAuthToken();
    if (!(await findLessonInClassroom(parseInt(id), classroomId))) {
      return NextResponse.json({ error: "Lesson not found" }, { status: 404 });
    }
    const parsed = takeAttendanceSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid body" }, { status: 400 });
    }

    await takeAttendance({
      lessonId: parseInt(id),
      lessonPeriodId: parseInt(periodId),
      ...parsed.data,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "Lesson not found") {
        return NextResponse.json({ error: error.message }, { status: 404 });
      }
      if (error.message === "Lesson period not found") {
        return NextResponse.json({ error: error.message }, { status: 404 });
      }
      if (error instanceof CardExhaustedError) {
        return NextResponse.json({ error: "card_exhausted" }, { status: 409 });
      }
      if (error.message === "Chosen card is not usable for this lesson") {
        // 點名頁指定的卡不能用在這堂（過期、用完、資格不符）——整筆沒寫。
        return NextResponse.json({ error: "card_not_usable" }, { status: 400 });
      }
      if (error.message === "Attendance already taken") {
        // 另一位老師／小幫手先點完了——前端據此說明原因並帶去結果頁。
        return NextResponse.json({ error: "attendance_already_taken" }, { status: 409 });
      }
    }
    console.error("[attendance] POST failed", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string; periodId: string }> }
) {
  try {
    const { id, periodId } = await params;
    const { classroomId } = await decodeAuthToken();
    if (!(await findLessonInClassroom(parseInt(id), classroomId))) {
      return NextResponse.json({ error: "Lesson not found" }, { status: 404 });
    }
    const parsed = takeAttendanceSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid body" }, { status: 400 });
    }

    await updateAttendance({
      lessonId: parseInt(id),
      lessonPeriodId: parseInt(periodId),
      ...parsed.data,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "Lesson not found") {
        return NextResponse.json({ error: error.message }, { status: 404 });
      }
      if (error.message === "Lesson period not found") {
        return NextResponse.json({ error: error.message }, { status: 404 });
      }
      if (error instanceof CardExhaustedError) {
        return NextResponse.json({ error: "card_exhausted" }, { status: 409 });
      }
      if (error.message === "Chosen card is not usable for this lesson") {
        // 點名頁指定的卡不能用在這堂（過期、用完、資格不符）——整筆沒寫。
        return NextResponse.json({ error: "card_not_usable" }, { status: 400 });
      }
    }
    console.error("[attendance] PUT failed", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
