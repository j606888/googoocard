"use client";

import { useEffect, useMemo, useState } from "react";
import { useGetStudentsQuery } from "@/store/slices/students";
import {
  useGetAttendanceCardPreviewQuery,
  useGetAttendanceQuery,
  useGetLessonQuery,
  useGetLessonStudentsQuery,
} from "@/store/slices/lessons";
import {
  recentPresence,
  regularityOf,
  type Regularity,
} from "@/domains/attendance/rosterInsights";
import { cardChoicesPayload } from "./attendanceRows";
import {
  attendanceProgress,
  attendanceRowTag,
  filterByKeyword,
  findPeriod,
  lessonCardStatus,
  lessonStudentIds,
  rowCardLine,
  selectStudents,
  splitByRoster,
  type RowTag,
} from "./attendanceFlow";

/**
 * 點名畫面的資料與選取狀態。外殼只負責排版與轉發事件。
 *
 * 放在 `src/hooks/` 而不是 PeriodAttendanceForm 底下：Wave 3 的桌面點名
 * 會是另一個外殼（同一份流程、不同呈現），到時要 import 同一顆 hook，
 * 擺在單一外殼的資料夾裡會變成跨資料夾相依。純推導在 `attendanceFlow.ts`。
 */
export const useAttendanceFlow = ({
  lessonId,
  periodId,
  defaultSelectedIds = [],
}: {
  lessonId: string;
  periodId: number;
  defaultSelectedIds?: number[];
}) => {
  const { data: students, isLoading: isStudentsLoading } = useGetStudentsQuery();
  const { data: lesson, isLoading: isLessonLoading } = useGetLessonQuery(lessonId);
  // 外殼（CheckPeriod / EditPeriod）也抓同一份，RTK Query 會共用快取、不會多打一次。
  const { data: records } = useGetAttendanceQuery({ id: Number(lessonId), periodId });
  // 名冊每個人每堂有沒有來：點名列的小圓點、「最近常來／很久沒來」分組。名冊外的人沒有。
  const { data: lessonStudents, isLoading: isLessonStudentsLoading } = useGetLessonStudentsQuery({
    id: Number(lessonId),
  });

  const [selectedIds, setSelectedIds] = useState<number[]>(defaultSelectedIds);
  const [keyword, setKeyword] = useState("");

  // 老師後台點名載入時會帶出已存在的紀錄（含自助簽到），用它預設勾選。
  // 只在「有東西可帶」時覆寫，避免把使用者取消勾選的結果又蓋回去。
  useEffect(() => {
    if (defaultSelectedIds.length > 0) setSelectedIds(defaultSelectedIds);
  }, [defaultSelectedIds]);

  const period = findPeriod(lesson, periodId);
  const attendStudentIds = useMemo(() => lessonStudentIds(lesson), [lesson]);
  const selectedStudents = useMemo(
    () => selectStudents(students, selectedIds),
    [students, selectedIds]
  );
  const filteredStudents = useMemo(
    () => filterByKeyword(students, keyword),
    [students, keyword]
  );

  const { roster: rosterStudents, others: otherStudents } = useMemo(
    () => splitByRoster(filteredStudents, attendStudentIds),
    [filteredStudents, attendStudentIds]
  );
  /** 名冊全員（不受搜尋影響）——審核抽屜要列出「還沒勾」的人。 */
  const allRosterStudents = useMemo(
    () => splitByRoster(students ?? [], attendStudentIds).roster,
    [students, attendStudentIds]
  );

  // 每列尾端的狀態標籤（最多一個）。這個時段已經扣到卡的（自助簽到當下扣的）
  // 今天已經付掉，不再標沒卡／剩幾堂。
  const rowTags = useMemo(() => {
    const covered = new Set(
      (records ?? []).filter((record) => record.cardId).map((record) => record.studentId)
    );
    const tags = new Map<number, RowTag>();
    for (const student of students ?? []) {
      const tag = attendanceRowTag({
        cardStatus: lesson ? lessonCardStatus(student, lesson) : undefined,
        unpaidAmount: student.unpaidAmount,
        cardCovered: covered.has(student.id),
      });
      if (tag) tags.set(student.id, tag);
    }
    return tags;
  }, [students, lesson, records]);

  // 每列第二行「會扣哪張卡」：伺服器照引擎的規則算好，這裡只多一支查詢，選取狀態不受影響。
  // 名冊與已有紀錄的人伺服器一律會算；名冊外、這次勾的人要把 id 帶過去。
  const extraStudentIds = useMemo(() => {
    const roster = new Set(attendStudentIds);
    return selectedIds.filter((id) => !roster.has(id)).sort((a, b) => a - b);
  }, [selectedIds, attendStudentIds]);
  const { data: cardPreviews } = useGetAttendanceCardPreviewQuery({
    id: Number(lessonId),
    periodId,
    extraStudentIds,
  });
  const cardLines = useMemo(() => {
    const lines = new Map<number, string>();
    for (const [studentId, preview] of Object.entries(cardPreviews ?? {})) {
      const line = rowCardLine(preview);
      if (line) lines.set(Number(studentId), line);
    }
    return lines;
  }, [cardPreviews]);
  /** 學生 id → 最近 4 堂有沒有來（舊→新）＋來的頻率。只有名冊上的人。 */
  const rosterPresence = useMemo(() => {
    const now = new Date();
    const map = new Map<number, { presence: boolean[]; regularity: Regularity }>();
    for (const student of lessonStudents ?? []) {
      map.set(student.id, {
        presence: recentPresence(student.attendances),
        regularity: regularityOf(student.attendances, now),
      });
    }
    return map;
  }, [lessonStudents]);

  // 「這堂用哪張卡？」老師選的（學生 id → studentCardId）。送出時只帶有勾、有得選的人。
  const [cardChoices, setCardChoices] = useState<Map<number, number>>(new Map());
  const chooseCard = (studentId: number, studentCardId: number) =>
    setCardChoices((prev) => new Map(prev).set(studentId, studentCardId));
  const cardChoicesToSubmit = useMemo(
    () => cardChoicesPayload(selectedIds, cardPreviews, cardChoices),
    [selectedIds, cardPreviews, cardChoices]
  );

  const progress = useMemo(
    () => attendanceProgress(selectedIds, attendStudentIds),
    [selectedIds, attendStudentIds]
  );

  const addStudent = (studentId: number) =>
    setSelectedIds((prev) =>
      prev.includes(studentId) ? prev : [...prev, studentId]
    );

  const removeStudent = (studentId: number) =>
    setSelectedIds((prev) => prev.filter((id) => id !== studentId));

  const toggleStudent = (studentId: number) =>
    setSelectedIds((prev) =>
      prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId]
    );

  /** 一次勾／取消一批（「全選」「全不選」）。 */
  const setMany = (studentIds: number[], checked: boolean) =>
    setSelectedIds((prev) => {
      const ids = new Set(studentIds);
      const rest = prev.filter((id) => !ids.has(id));
      return checked ? [...rest, ...studentIds] : rest;
    });

  return {
    /** 這次要點名的時段；undefined 代表 lesson 還沒載入或時段不屬於這堂課。 */
    period,
    /** 名單或課程還在第一次載入——外殼用來顯示骨架，免得名單先空白再跳出來。 */
    isLoading: isStudentsLoading || isLessonLoading || isLessonStudentsLoading,
    /** 已在課程名冊上的學生 id。 */
    attendStudentIds,
    /** 目前勾選的學生（維持 students 的原始順序）。 */
    selectedStudents,
    selectedIds,
    /** 依搜尋關鍵字過濾後的完整名單。 */
    filteredStudents,
    /** 過濾後、在這門課名冊上的學生。 */
    rosterStudents,
    /** 過濾後、不在名冊上的學生。 */
    otherStudents,
    allRosterStudents,
    /** 學生 id → 列尾狀態標籤；沒問題的學生不在裡面。 */
    rowTags,
    /** 學生 id → 「進階6堂 · 扣完剩 3 堂」；沒有可講的不在裡面。 */
    cardLines,
    /** 伺服器的選卡預覽原樣（換卡要看 `options`）。 */
    cardPreviews,
    /** 學生 id → 最近幾堂有沒有來＋來的頻率（只有名冊上的人）。 */
    rosterPresence,
    /** 老師換過的卡：學生 id → studentCardId。 */
    cardChoices,
    chooseCard,
    /** 送出點名時的 `cardChoices`；沒有就是 undefined。 */
    cardChoicesToSubmit,
    /** 頁首的「幾個人到了／應到幾個」。 */
    progress,
    lesson,
    keyword,
    search: setKeyword,
    addStudent,
    removeStudent,
    toggleStudent,
    setMany,
    setSelectedIds,
  };
};
