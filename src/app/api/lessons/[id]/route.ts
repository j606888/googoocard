import { Prisma } from "@prisma/client";
import { resolveDropInInput } from "@/lib/dropInOptions";
import { exceedsTermSessions, resolveTermInput } from "@/lib/termEnrollment";
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { decodeAuthToken } from "@/lib/auth";
import { lessonStaff, notifyLessonAssigned } from "@/service/lessonAssignment";
import {
  allTeachersInClassroom,
  findDanceStyleInClassroom,
  findLessonInClassroom,
  findLessonGroupInClassroom,
  findLocationInClassroom,
} from "@/lib/authz";
import { danceStyleSummarySelect } from "@/lib/danceStyles";
import { locationSummarySelect } from "@/lib/locations";
import { teacherSummarySelect } from "@/lib/teachers";
import { DraftLesson } from "@/store/slices/lessons";
import { toStudentPayload } from "@/service/studentDetail";
import { cardMatchesLesson } from "@/domains/qualification";
import { isValidDanceLevel } from "@/lib/danceLevels";
import { isValidLessonKind, isValidSessionsPerAttendance } from "@/lib/lessonKind";
import { refreshLesson } from "@/service/lesson";
import { deleteLesson } from "@/service/lessonDeletion";
import { apiRoute, parseId } from "@/lib/apiRoute";
import { ApiError } from "@/lib/apiError";
import { resolveAssistantIds } from "@/service/lessonAssistants";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { classroomId } = await decodeAuthToken();

  // PUT/DELETE in this file were scoped in commit 00cf407; GET was left
  // unauthenticated, exposing any lesson's roster, teachers and cards.
  const scoped = await findLessonInClassroom(parseInt(id), classroomId);
  if (!scoped) {
    return NextResponse.json({ error: "Lesson not found" }, { status: 404 });
  }

  const lesson = await prisma.lesson.findUnique({
    where: { id: scoped.id },
    include: {
      danceStyle: { select: danceStyleSummarySelect },
      periods: {
        orderBy: {
          startTime: "asc",
        },
      },
      students: {
        include: {
          student: true,
        },
      },
      teachers: {
        include: {
          teacher: { select: teacherSummarySelect },
        },
      },
      assistants: { select: { teacher: { select: teacherSummarySelect } }, orderBy: { id: "asc" } },
      cards: {
        include: {
          card: { include: { danceStyle: { select: danceStyleSummarySelect } } },
        },
      },
      group: {
        select: { id: true, name: true },
      },
      location: { select: locationSummarySelect },
    },
  });

  if (!lesson) {
    return NextResponse.json({ error: "Lesson not found" }, { status: 404 });
  }

  const result = {
    ...lesson,
    // Whitelist — the raw Student row carries `lineBindKey`. See toStudentPayload.
    students: lesson.students.map((student) => toStudentPayload(student.student)),
    teachers: lesson.teachers.map((teacher) => teacher.teacher),
    assistants: lesson.assistants.map((assistant) => assistant.teacher),
    cards: lesson.cards.map((card) => card.card),
  };

  return NextResponse.json(result);
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { classroomId, userId } = await decodeAuthToken();
  if (!(await findLessonInClassroom(parseInt(id), classroomId))) {
    return NextResponse.json({ error: "Lesson not found" }, { status: 404 });
  }
  const draftLesson = await request.json() as DraftLesson;

  if (draftLesson.level !== undefined && !isValidDanceLevel(draftLesson.level)) {
    return NextResponse.json({ error: "Invalid level" }, { status: 400 });
  }
  if (draftLesson.kind !== undefined && !isValidLessonKind(draftLesson.kind)) {
    return NextResponse.json({ error: "Invalid kind" }, { status: 400 });
  }
  if (
    draftLesson.sessionsPerAttendance !== undefined &&
    !isValidSessionsPerAttendance(draftLesson.sessionsPerAttendance)
  ) {
    return NextResponse.json({ error: "Invalid sessionsPerAttendance" }, { status: 400 });
  }
  const dropIn = resolveDropInInput(draftLesson);
  if (dropIn === "invalid") {
    return NextResponse.json({ error: "Invalid dropInPrice" }, { status: 400 });
  }
  const term = resolveTermInput(draftLesson);
  if (term === "invalid") {
    return NextResponse.json({ error: "INVALID_TERM" }, { status: 400 });
  }
  {
    const current = await prisma.lesson.findUnique({
      where: { id: parseInt(id) },
      select: {
        kind: true,
        termPrice: true,
        termSessions: true,
        _count: { select: { periods: true, enrollments: true } },
      },
    });
    const nextSessions = term === undefined ? current?.termSessions ?? null : term.termSessions;
    const nextKind = draftLesson.kind ?? current?.kind;
    if (nextSessions !== null && nextKind !== "fixed") {
      return NextResponse.json({ error: "TERM_REQUIRES_FIXED" }, { status: 400 });
    }
    if (exceedsTermSessions(current?._count.periods ?? 0, nextSessions)) {
      return NextResponse.json({ error: "TERM_SESSIONS_EXCEEDED" }, { status: 400 });
    }
    // 已經有人報整期：整期價與堂數都鎖住（報名的堂數 = 課程的；改了會回頭改每堂價）。
    if (
      current &&
      current._count.enrollments > 0 &&
      term !== undefined &&
      (term.termPrice !== current.termPrice || term.termSessions !== current.termSessions)
    ) {
      return NextResponse.json({ error: "TERM_LOCKED" }, { status: 400 });
    }
  }

  if (typeof draftLesson.danceStyleId !== "number") {
    return NextResponse.json({ error: "DANCE_STYLE_REQUIRED" }, { status: 400 });
  }
  if (!(await findDanceStyleInClassroom(draftLesson.danceStyleId, classroomId))) {
    return NextResponse.json({ error: "DANCE_STYLE_NOT_FOUND" }, { status: 400 });
  }
  // teacherIds are caller-controlled too — another classroom's teacher must not
  // be attachable (or show up on that teacher's page).
  if (
    !Array.isArray(draftLesson.teacherIds) ||
    !(await allTeachersInClassroom(draftLesson.teacherIds, classroomId))
  ) {
    return NextResponse.json({ error: "TEACHER_NOT_FOUND" }, { status: 400 });
  }
  // 小幫手也是本教室的 Teacher，而且不能同時是這門課的老師。
  const assistantIds = await resolveAssistantIds(draftLesson, classroomId);
  if ("error" in assistantIds) {
    return NextResponse.json({ error: assistantIds.error }, { status: 400 });
  }

  if (
    draftLesson.groupId != null &&
    !(await findLessonGroupInClassroom(draftLesson.groupId, classroomId))
  ) {
    return NextResponse.json({ error: "Group not found" }, { status: 404 });
  }
  if (
    draftLesson.locationId != null &&
    !(await findLocationInClassroom(draftLesson.locationId, classroomId))
  ) {
    return NextResponse.json({ error: "LOCATION_NOT_FOUND" }, { status: 400 });
  }

  const cards = await prisma.card.findMany({
    where: { id: { in: draftLesson.cardIds } },
  });
  const mismatchedCards = cards.filter(
    (card) => !cardMatchesLesson(card, draftLesson.danceStyleId)
  );
  if (mismatchedCards.length > 0) {
    return NextResponse.json(
      {
        error: "PRACTICE_CARD_DANCE_TYPE_MISMATCH",
        cardNames: mismatchedCards.map((card) => card.name),
      },
      { status: 400 }
    );
  }

  const staffBefore = await lessonStaff(parseInt(id));
  const lesson = await prisma.lesson.update({
    where: { id: parseInt(id) },
    data: {
      name: draftLesson.lessonName,
      danceStyleId: draftLesson.danceStyleId,
      level: draftLesson.level,
      kind: draftLesson.kind,
      sessionsPerAttendance: draftLesson.sessionsPerAttendance,
      dropInPrice: dropIn.dropInPrice,
      dropInOptions:
        dropIn.dropInOptions === undefined ? undefined : (dropIn.dropInOptions ?? Prisma.DbNull),
      termPrice: term?.termPrice,
      termSessions: term?.termSessions,
      termSelfEnroll: typeof draftLesson.termSelfEnroll === "boolean" ? draftLesson.termSelfEnroll : undefined,
      groupId: draftLesson.groupId ?? null,
      locationId: draftLesson.locationId ?? null,
    },
  });

  await prisma.lessonTeacher.deleteMany({
    where: { lessonId: parseInt(id) },
  });
  await prisma.lessonTeacher.createMany({
    data: draftLesson.teacherIds.map((teacherId) => ({ teacherId, lessonId: parseInt(id) })),
  });

  // 沒送 assistantIds = 不動小幫手；只把剛變成老師的人從小幫手拿掉（老師優先）。
  await prisma.lessonAssistant.deleteMany({
    where: {
      lessonId: parseInt(id),
      ...(assistantIds.ids === undefined ? { teacherId: { in: draftLesson.teacherIds } } : {}),
    },
  });
  if (assistantIds.ids) {
    await prisma.lessonAssistant.createMany({
      data: assistantIds.ids.map((teacherId) => ({ teacherId, lessonId: parseInt(id) })),
    });
  }

  await prisma.lessonCard.deleteMany({
    where: { lessonId: parseInt(id) },
  });
  await prisma.lessonCard.createMany({
    data: draftLesson.cardIds.map((cardId) => ({ cardId, lessonId: parseInt(id) })),
  });

  // Switching kind can move the lesson between 進行中 and 已結束.
  await refreshLesson(lesson.id);
  if (userId) await notifyLessonAssigned(lesson.id, staffBefore, userId);
  return NextResponse.json(lesson);
}

/** 有出席、點過名或有整期報名 → 409 `LESSON_IN_USE`，什麼都不刪。 */
export const DELETE = apiRoute<{ id: string }>(async ({ params, classroomId }) => {
  const lessonId = parseId(params.id, "lesson id");
  if (!(await findLessonInClassroom(lessonId, classroomId))) {
    throw new ApiError(404, "NOT_FOUND", "Lesson not found");
  }
  await deleteLesson(lessonId);
  return { success: true };
});
