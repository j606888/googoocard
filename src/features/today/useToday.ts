"use client";

import { useEffect, useMemo, useState } from "react";
import {
  useGetAttendanceQuery,
  useGetLessonAgendaQuery,
  useGetLessonWeekQuery,
  useGetUsualTodayQuery,
} from "@/store/slices/lessons";
import { useGetMeQuery, useGetMyLessonsQuery } from "@/store/slices/me";
import { useGetTodosQuery } from "@/store/slices/todos";
import type { Todos, TodoScope } from "@/store/slices/todos";
import { useGetConfirmedPaymentsQuery } from "@/store/slices/payments";
import { useGetIncomeMonthQuery } from "@/store/slices/income";
import { useClassroomGuard } from "@/hooks/useClassroomGuard";
import { taipeiWeekStartKey, toTaipeiDateKey, toTaipeiMonthKey } from "@/lib/taipei-date";
import { useNow } from "../lessons/useLessonAgenda";
import { isMyLesson } from "../lessons/lessonSeries";
import { payRows } from "../income/incomeInsights";
import { unpaidGroups } from "../payments/payments";
import {
  buildToday,
  countToday,
  dayLabel,
  greeting,
  moneyRows,
  periodDue,
  recentCheckIns,
  todayRole,
  todoRows,
  weekStrip,
} from "./today";

// 學生會自己用 LINE 簽到、別的老師會點名：掛載與回到分頁時都重抓。
const LIVE = { refetchOnMountOrArgChange: true, refetchOnFocus: true } as const;

const NO_RENEWALS: Todos["needsRenewal"] = [];

/**
 * 「今天」頁唯一的 hook：畫面只管排版，哪一堂是主角、數字怎麼算都在這裡和 `today.ts`。
 *
 * 誰看到什麼（2026-12，每日營運改版 S4，設計稿 Role1–3）——照身分排，`todayRole()`：
 *  - 管理員（負責人／管理員）：錢收齊了嗎、全教室今天的課、全教室還要處理的、這個月收到多少
 *  - 老師：自己的課（主角卡帶「N 人下課要付」）、我的課還要處理的、這個月我的薪資
 *  - 小幫手：自己協助的課、只有補點名——**今天頁不放任何金額**（權限沒變，別頁照樣看得到）
 * 待處理只抓一個範圍：管理員全教室，其他人我的課。
 */
export const useToday = () => {
  const now = useNow();
  // 伺服器在 UTC、老師在台北：日期和問候語等掛上之後才用瀏覽器的時間算，
  // 不然 SSR 的「11/19 晚安」會跟畫面上的「11/20 早安」對不起來（hydration mismatch）。
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const { current, isLoading: classroomLoading } = useClassroomGuard();
  const role = todayRole(current?.role);
  const isAdmin = role === "admin";
  const showMoney = role !== "assistant";
  const { data: me } = useGetMeQuery();
  const agenda = useGetLessonAgendaQuery(undefined, LIVE);
  const myLessons = useGetMyLessonsQuery(undefined, LIVE);
  const usual = useGetUsualTodayQuery(undefined, LIVE);
  const scope: TodoScope = isAdmin ? "all" : "mine";
  const todos = useGetTodosQuery(scope, { refetchOnFocus: true, skip: !current });

  const myTeacherId = agenda.data?.myTeacherId ?? null;
  const view = useMemo(
    () => buildToday(agenda.data?.periods ?? [], now, myTeacherId, isAdmin),
    [agenda.data, now, myTeacherId, isAdmin]
  );
  const hero = view.hero;

  // 錢：收款頁那兩組濃縮成兩列；主角那一堂另外算「N 人下課要付」。
  const money = useMemo(
    () => (showMoney && todos.data ? moneyRows(unpaidGroups(todos.data, now)) : []),
    [showMoney, todos.data, now]
  );
  const heroDue = useMemo(
    () => (showMoney && todos.data && hero && view.heroIsToday ? periodDue(todos.data, hero.period) : null),
    [showMoney, todos.data, hero, view.heroIsToday]
  );

  // 剛簽到：只有上課中、還沒點名的那堂才抓名單。
  const live = hero?.state === "inClass" && !hero.period.attendanceTakenAt ? hero.period : null;
  const attendance = useGetAttendanceQuery(
    { id: live?.lesson.id ?? 0, periodId: live?.id ?? 0 },
    { ...LIVE, skip: !live }
  );
  const recent = useMemo(
    () => (live && attendance.currentData ? recentCheckIns(attendance.currentData) : []),
    [live, attendance.currentData]
  );

  // 一週課表條：今天（照目前的範圍）沒課才需要。
  const noLessonToday = !agenda.isLoading && !view.heroIsToday && view.later.length === 0;
  const weekStart = taipeiWeekStartKey(now);
  const week = useGetLessonWeekQuery(weekStart, { skip: !noLessonToday });
  const weekDays = useMemo(() => {
    if (!noLessonToday || !week.data) return [];
    const periods =
      !isAdmin && view.scope === "mine" && myTeacherId !== null
        ? week.data.periods.filter((period) => isMyLesson(period.lesson, myTeacherId))
        : week.data.periods;
    return weekStrip(periods, weekStart, toTaipeiDateKey(now), toTaipeiDateKey);
  }, [noLessonToday, week.data, isAdmin, view.scope, myTeacherId, weekStart, now]);

  const month = toTaipeiMonthKey(now);
  const confirmed = useGetConfirmedPaymentsQuery(month, { skip: !isAdmin });
  // 老師：這個月我的薪資（收入頁「付老師」同一份算法，只挑自己那一列）。
  const income = useGetIncomeMonthQuery(month, { skip: role !== "teacher" || myTeacherId === null });
  const myPay = useMemo(() => {
    if (!income.data || myTeacherId === null) return null;
    const row = payRows(income.data.lessons.filter((lesson) => lesson.taken), myTeacherId).find(
      (pay) => pay.teacherId === myTeacherId
    );
    return row ? { amount: row.amount, lessons: row.lessons.length, teacherId: myTeacherId } : null;
  }, [income.data, myTeacherId]);

  return {
    now,
    isLoading: !mounted || classroomLoading || agenda.isLoading,
    greeting: mounted ? greeting(now) : null,
    dateLabel: mounted ? dayLabel(now) : null,
    name: me?.name ?? null,
    role,
    classroomId: current?.id,
    /** 待處理的範圍：管理員全教室，其他人我的課（鈴鐺開在同一個範圍）。 */
    scope,
    /** 連著老師資料的人才有「今天教幾堂」；沒教課的成員是 null。 */
    todayCount: myLessons.data?.teacher ? countToday(myLessons.data.periods, now) : null,
    view,
    /** 還沒點名的：管理員看全教室，其他人看自己的課。 */
    overdue: isAdmin ? view.allOverdue : view.scope === "mine" ? view.overdue : [],
    /** 待處理（未付款那一列不在這裡——錢另外用 `money` 講）；小幫手只管補點名，沒有。 */
    todoRows: todos.data && showMoney ? todoRows(todos.data).filter((row) => row.key !== "unpaid") : [],
    /** 「已經沒卡」是哪幾位——那一列在今天頁原地展開，不開鈴鐺。 */
    renewals: todos.data?.needsRenewal ?? NO_RENEWALS,
    money,
    heroDue,
    recent,
    weekDays,
    /** 管理員：這個月確認收到的錢；還沒抓到是 null。 */
    monthReceived: isAdmin ? confirmed.data?.total ?? null : null,
    myPay,
    /** 平常有課、今天還沒開（管理員看全教室，其他人看自己的課）。 */
    usual: usual.data ?? [],
  };
};
