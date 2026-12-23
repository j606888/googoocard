import prisma from "@/lib/prisma";
import { formatCardSerial, parseCardSerial } from "@/lib/cardSerial";

const STUDENT_LIMIT = 8;
const LESSON_LIMIT = 6;

export interface SearchResults {
  students: { id: number; name: string; archived: boolean }[];
  lessons: { id: number; name: string; finished: boolean; locationName: string | null }[];
  /** 只有輸入的是卡號（A0412／#a0412）時才有。 */
  cards: {
    id: number;
    serial: string;
    cardName: string;
    studentId: number;
    studentName: string;
    remainingSessions: number;
  }[];
}

const EMPTY: SearchResults = { students: [], lessons: [], cards: [] };

/**
 * 全站搜尋（⌘K）：學生名字、課名、卡號，一律只找這間教室的。
 * 在籍的學生、開課中的課排前面；封存的學生、結束的課也找得到（老師常拿舊資料來查）。
 * 回傳的欄位一個一個挑，不把資料列整個丟出去（lineBindKey／checkinKey 這類不能外流）。
 */
export async function searchClassroom(classroomId: number, rawQuery: string): Promise<SearchResults> {
  const query = rawQuery.trim();
  if (!query) return EMPTY;
  const serialNumber = parseCardSerial(query);

  const [students, lessons, cards] = await Promise.all([
    prisma.student.findMany({
      where: { classroomId, name: { contains: query, mode: "insensitive" } },
      orderBy: [{ archivedAt: { sort: "asc", nulls: "first" } }, { name: "asc" }],
      take: STUDENT_LIMIT,
      select: { id: true, name: true, archivedAt: true },
    }),
    prisma.lesson.findMany({
      where: { classroomId, name: { contains: query, mode: "insensitive" } },
      // "inProgress" > "finished"：開課中的在前，再來新的在前。
      orderBy: [{ status: "desc" }, { id: "desc" }],
      take: LESSON_LIMIT,
      select: { id: true, name: true, status: true, location: { select: { name: true } } },
    }),
    serialNumber === null
      ? []
      : prisma.studentCard.findMany({
          where: { serialNumber, student: { classroomId } },
          take: 3,
          select: {
            id: true,
            serialNumber: true,
            remainingSessions: true,
            card: { select: { name: true } },
            student: { select: { id: true, name: true } },
          },
        }),
  ]);

  return {
    students: students.map((s) => ({ id: s.id, name: s.name, archived: s.archivedAt !== null })),
    lessons: lessons.map((l) => ({
      id: l.id,
      name: l.name,
      finished: l.status === "finished",
      locationName: l.location?.name ?? null,
    })),
    cards: cards.map((c) => ({
      id: c.id,
      serial: formatCardSerial(c.serialNumber),
      cardName: c.card.name,
      studentId: c.student.id,
      studentName: c.student.name,
      remainingSessions: c.remainingSessions,
    })),
  };
}
