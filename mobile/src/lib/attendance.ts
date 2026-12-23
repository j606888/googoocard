// 原生點名（app/check.tsx）的資料：整包名單存在手機裡，沒網路也打得開；送不出去的點名排進待送，連上再送。
// 伺服器：GET /api/lessons/:id/periods/:periodId/app-attendance（../src/service/appAttendance.ts）
// 只做「誰有來」——沒卡、多張卡不擋，怎麼付、換哪張卡到網頁的下課結帳頁處理（2026-12 設計稿 A）
import { Directory, File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';

import { api, ApiError, NetworkError } from './api';
import { onSignOut } from './session';

export type AttendanceRow = {
  id: number;
  name: string;
  avatarUrl: string;
  note: string | null;
  group: 'checked' | 'expected' | 'roster' | 'other';
  origins: string[];
  tag: { tone: 'danger' | 'warning' | 'neutral'; label: string } | null;
  line: string | null;
  studentNote: string | null;
  bookingNote: string | null;
  defaultCardId: number | null;
};

export type AttendanceBundle = {
  classroomId: number;
  lesson: { id: number; name: string; locationName: string | null };
  period: { id: number; startTime: string; endTime: string };
  /** web = 這堂 App 不接（點過名了、有人報整期），開網頁的點名頁 */
  mode: 'native' | 'web';
  rows: AttendanceRow[];
  /** 抓資料當下這堂已經有紀錄的人（自助簽到…） */
  recordStudentIds: number[];
};

export type PendingAttendance = {
  classroomId: number;
  lessonId: number;
  periodId: number;
  lessonName: string;
  startTime: string;
  studentIds: number[];
  /** 勾的當下知道有紀錄的人。送出時伺服器多出來的（之後才自助簽到的）要一起留著，不然會被當成取消勾選而退卡 */
  knownRecordIds: number[];
  cardChoices: Record<string, number>;
  queuedAt: string;
  /** 連得上、但伺服器不收的次數（背景重送用）；到 MAX_FAILURES 就放棄並提醒 */
  failures?: number;
};

const dir = () => new Directory(Paths.document, 'attendance');
const ensureDir = () => {
  const d = dir();
  if (!d.exists) d.create({ intermediates: true });
  return d;
};
const bundleFile = (periodId: number) => new File(ensureDir(), `period-${periodId}.json`);
const queueFile = () => new File(ensureDir(), 'queue.json');

function writeJson(file: File, value: unknown) {
  try {
    if (!file.exists) file.create();
    file.write(JSON.stringify(value));
  } catch {
    // 存不了就當沒有暫存，下次有網路再抓
  }
}

async function readJson<T>(file: File): Promise<T | null> {
  try {
    return file.exists ? (JSON.parse(await file.text()) as T) : null;
  } catch {
    return null;
  }
}

export const attendancePath = (lessonId: number, periodId: number) => `/lessons/${lessonId}/periods/${periodId}`;

/** 網頁的點名頁路徑 → { lessonId, periodId, query }；不是點名頁回 null（修改點名 check-edit 不算）。 */
export function parseCheckPath(path: string) {
  const match = /^\/lessons\/(\d+)\/periods\/(\d+)\/check(\?[^#]*)?$/.exec(path);
  return match ? { lessonId: match[1], periodId: match[2], query: match[3] ?? '' } : null;
}

export const cachedBundle = (periodId: number) => readJson<AttendanceBundle>(bundleFile(periodId));

/** 抓最新的一包並存起來。沒網路丟 NetworkError。 */
export async function fetchBundle(lessonId: number, periodId: number): Promise<AttendanceBundle> {
  const bundle = await api<AttendanceBundle>(`/api${attendancePath(lessonId, periodId)}/app-attendance`);
  // 交回網頁的堂（點過名了、有人報整期）不留暫存：離線時留著一份點名前的舊名單只會讓人白勾
  if (bundle.mode === 'native') writeJson(bundleFile(periodId), bundle);
  else dropBundle(periodId);
  return bundle;
}

/** 這堂點完了：暫存的名單是點名前的樣子，丟掉。 */
export function dropBundle(periodId: number) {
  try {
    const file = bundleFile(periodId);
    if (file.exists) file.delete();
  } catch {
    // 刪不掉就留著，下次有網路會被新的蓋掉
  }
}

type Agenda = { periods: { id: number; startTime: string; attendanceTakenAt: string | null; lesson: { id: number } }[] };
const PREFETCH_WINDOW_MS = 18 * 3_600_000;
const PREFETCH_MAX = 6;

/** 回到今天頁時：把今天前後還沒點名的幾堂先抓下來，到教室沒網路也打得開。失敗就算了。 */
export async function prefetchToday() {
  try {
    const { periods } = await api<Agenda>('/api/lessons/agenda');
    const now = Date.now();
    const near = periods
      .filter((p) => !p.attendanceTakenAt && Math.abs(new Date(p.startTime).getTime() - now) < PREFETCH_WINDOW_MS)
      .slice(0, PREFETCH_MAX);
    await Promise.all(near.map((p) => fetchBundle(p.lesson.id, p.id).catch(() => null)));
  } catch {
    // 沒網路、沒教室
  }
}

// ---- 待送的點名 ----

let queue: PendingAttendance[] | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

async function loadQueue(): Promise<PendingAttendance[]> {
  if (!queue) queue = (await readJson<PendingAttendance[]>(queueFile())) ?? [];
  return queue;
}

function saveQueue(next: PendingAttendance[]) {
  queue = next;
  writeJson(queueFile(), next);
  emit();
}

/** 待送的點名（還沒讀完檔案時是空的）。 */
export function usePendingAttendance(): PendingAttendance[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      void loadQueue().then(emit);
      return () => {
        listeners.delete(l);
      };
    },
    () => queue ?? EMPTY,
  );
}
const EMPTY: PendingAttendance[] = [];

export async function enqueue(item: PendingAttendance) {
  const rest = (await loadQueue()).filter((p) => p.periodId !== item.periodId);
  saveQueue([...rest, item]);
}

export async function dequeue(periodId: number) {
  saveQueue((await loadQueue()).filter((p) => p.periodId !== periodId));
}

export type SubmitResult =
  /** 送出去了 */
  | 'sent'
  /** 別人先點完了——這一筆不用送 */
  | 'alreadyTaken'
  /** 連不上：留著再試 */
  | 'offline'
  /** 連得上、但這次伺服器沒收（5xx、卡剛好被用完…）：可以再試，試太多次就放棄 */
  | 'failed'
  /** 這堂不見了、或伺服器不收：留著也送不出去 */
  | 'rejected';

const MAX_FAILURES = 5;

/**
 * 送一筆點名（跟網頁 CheckPeriod 同一個做法）：先重抓這堂現有的紀錄，把勾的當下還不知道的人（之後才自助簽到的）
 * 一起留著，再 POST。指定的卡不能用了（離線時卡況變了）就不指定、交給結帳頁選。
 */
export async function submitAttendance(item: PendingAttendance): Promise<SubmitResult> {
  const base = `/api${attendancePath(item.lessonId, item.periodId)}/attendance`;
  try {
    const current = await api<{ studentId: number }[]>(base);
    const known = new Set(item.knownRecordIds);
    const arrivedSince = current.map((r) => r.studentId).filter((id) => !known.has(id));
    const studentIds = [...new Set([...item.studentIds, ...arrivedSince])];
    const post = (cardChoices: Record<string, number>) =>
      api(base, {
        method: 'POST',
        body: JSON.stringify({ studentIds, ...(Object.keys(cardChoices).length > 0 && { cardChoices }) }),
      });
    try {
      await post(item.cardChoices);
    } catch (e) {
      if (!(e instanceof ApiError) || (e.body as { error?: string } | null)?.error !== 'card_not_usable') throw e;
      await post({});
    }
    return 'sent';
  } catch (e) {
    if (e instanceof NetworkError) return 'offline';
    if (e instanceof ApiError) {
      if ((e.body as { error?: string } | null)?.error === 'attendance_already_taken') return 'alreadyTaken';
      // 401：token 失效，App 會登出；待送留在手機裡，重新登入後再送
      if (e.status === 401) return 'offline';
      // 找不到這堂、格式不收：再試也一樣
      if (e.status === 404 || e.status === 400) return 'rejected';
      return 'failed';
    }
    return 'failed';
  }
}

/** 現在開著的原生點名頁是哪一堂（那一堂送出去了由它自己帶去結帳頁，背景重送不用再提醒）。 */
export const activeCheck = { periodId: null as number | null };

let flushing = false;

/**
 * 把待送的點名送出去。只送「目前教室」的（token 跟著目前教室，別間的要等切回去）。
 * 回傳這次處理掉的：sent／alreadyTaken／rejected。
 */
export async function flushPending(): Promise<{ item: PendingAttendance; result: SubmitResult }[]> {
  if (flushing) return [];
  flushing = true;
  const done: { item: PendingAttendance; result: SubmitResult }[] = [];
  try {
    const items = await loadQueue();
    if (items.length === 0) return done;
    let currentClassroomId: number | null;
    try {
      currentClassroomId = (await api<{ currentClassroomId: number | null }>('/api/classrooms')).currentClassroomId;
    } catch {
      return done;
    }
    for (const item of items) {
      if (item.classroomId !== currentClassroomId) continue;
      // 點名頁開著的那一堂由它自己送（老師可能正在改勾選），背景不搶
      if (item.periodId === activeCheck.periodId) continue;
      let result = await submitAttendance(item);
      if (result === 'offline') break;
      if (result === 'failed') {
        // 這一筆伺服器不收不該卡住後面的；試太多次就當成送不出去，提醒老師重新點名
        const failures = (item.failures ?? 0) + 1;
        if (failures < MAX_FAILURES) {
          saveQueue((await loadQueue()).map((p) => (p.periodId === item.periodId ? { ...p, failures } : p)));
          continue;
        }
        result = 'rejected';
      }
      await dequeue(item.periodId);
      if (result !== 'rejected') dropBundle(item.periodId);
      done.push({ item, result });
    }
    return done;
  } finally {
    flushing = false;
  }
}

// 登出：這支手機不留名單（名字、頭像、卡況）。待送的點名留著——token 失效被登出時，
// 離線記下的那幾堂不能跟著不見；重新登入、目前教室是那一間時會再送（裡面只有 id 和課名）
onSignOut(async () => {
  try {
    for (const entry of dir().exists ? dir().list() : []) {
      if (entry instanceof File && entry.name.startsWith('period-')) entry.delete();
    }
  } catch {
    // 刪不掉就留著，下一個登入的人也讀不到別間教室的課（API 會擋）
  }
});
