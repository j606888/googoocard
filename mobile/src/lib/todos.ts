// 「待處理」：GET /api/todos（網頁版 src/service/todos.ts），網頁鈴鐺和這裡讀同一份
import * as Notifications from 'expo-notifications';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { api } from './api';
import { useSession } from './session';

export type StudentRef = { id: number; name: string; avatarUrl: string };

export type TodoScope = 'mine' | 'all';
export type TodoTab = 'urgent' | 'reminders';

// 伺服器的型別在 src/service/todos.ts（getTodos 的回傳值）；這裡照抄，日期是 ISO 字串
export type Todos = {
  unpaidCards: {
    id: number;
    serialNumber: number;
    cardName: string;
    finalPrice: number;
    purchaseSource: string;
    usedSessions: number;
    totalSessions: number;
    createdAt: string;
    student: StudentRef;
  }[];
  /** 單堂付費還沒收 */
  unpaidDropIns: {
    id: number;
    amount: number;
    optionName: string | null;
    createdAt: string;
    student: StudentRef;
    lessonId: number;
    lessonName: string;
    lessonPeriodId: number;
    lessonPeriodStartTime: string;
  }[];
  /** 報名整期還沒收 */
  unpaidEnrollments: {
    id: number;
    price: number;
    sessions: number;
    createdAt: string;
    student: StudentRef;
    lessonId: number;
    lessonName: string;
  }[];
  /** 已經沒卡、且近 7 天有來上課的人 */
  needsRenewal: {
    student: StudentRef;
    since: string;
    lastAttendedAt: string;
    lineBound: boolean;
    lastRemindedAt: string | null;
  }[];
  /** 已經沒卡、但超過 7 天沒來的人數（不逐筆列） */
  inactiveRenewalCount: number;
  unboundAttendance: {
    id: number;
    source: string;
    student: StudentRef;
    lessonId: number;
    lessonName: string;
    lessonPeriodId: number;
    lessonPeriodStartTime: string;
  }[];
  trialFollowUps: { student: StudentRef; lessonId: number; lessonName: string; trialAt: string }[];
  /** 同名的在籍學生組（多半是自助登記的新同學 ↔ 沒綁 LINE 的舊生） */
  possibleDuplicates: {
    name: string;
    students: (StudentRef & { lineBound: boolean; createdAt: string })[];
  }[];
  /** 學生掃門口 QR 自己認領了名單上的人，等老師確認 */
  lineSelfClaims: { student: StudentRef; lineDisplayName: string | null; claimedAt: string }[];
  urgentCount: number;
  reminderCount: number;
  /** = urgentCount；圖示數字只算這個，提醒類不算 */
  total: number;
};

/** 只更新 App 圖示上的數字（要處理的件數），不動畫面。 */
export async function refreshBadge() {
  try {
    const data = await api<Pick<Todos, 'total'>>('/api/todos');
    await Notifications.setBadgeCountAsync(data.total).catch(() => false);
  } catch {
    // 沒網路、沒教室：數字留著上一次的
  }
}

/** `scope` 是 null 時先不抓（還不知道角色，免得先抓全教室再換成我的課）。 */
export function useTodos(scope: TodoScope | null) {
  const { epoch } = useSession();
  const [todos, setTodos] = useState<Todos | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api<Todos>(scope === 'mine' ? '/api/todos?scope=mine' : '/api/todos');
      setTodos(data);
      setError(null);
      // 圖示上的數字是全教室的（跟推播帶的 badge 同一個算法），看「我的課」時不動它
      if (scope === 'all') await Notifications.setBadgeCountAsync(data.total).catch(() => false);
    } catch (e) {
      setError(e);
    }
  }, [scope]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  // 每次回到這頁都重抓（例如在網站確認收款後回來），換教室（epoch 變了）也重抓
  useFocusEffect(
    useCallback(() => {
      if (scope) void load();
      // eslint-disable-next-line react-hooks/exhaustive-deps -- epoch 只是「要重抓」的訊號
    }, [load, epoch]),
  );

  return { todos, error, refreshing, refresh, reload: load };
}

// 跟網頁版 src/lib/cardSerial.ts 同一套：1 → #A0001、10000 → #B0001
export function formatCardSerial(serialNumber: number): string {
  const index = serialNumber - 1;
  const letter = String.fromCharCode(65 + Math.floor(index / 9999));
  return `#${letter}${String((index % 9999) + 1).padStart(4, '0')}`;
}

export const formatMoney = (amount: number) => Math.round(amount).toLocaleString('en-US');

export const formatDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};

export const daysSince = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
