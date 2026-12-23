// 學生的分頁：網站的 /liff/*（跟 LINE 裡同一套頁面）。身分不用 cookie，載入前把學生 token 放進網頁，
// 網頁版 src/lib/liffClient.ts 看到就不走 LIFF
import { API_URL } from './config';

export const STUDENT_TABS = ['/liff/checkin', '/liff/cards', '/liff/schedule', '/liff/plans'] as const;
export type StudentTabPath = (typeof STUDENT_TABS)[number];

export const studentRouteOf = (path: StudentTabPath) =>
  path === '/liff/checkin' ? '/student' : (`/student/${path.slice('/liff/'.length)}` as '/student/cards');

// 只給我們自己的網站。網頁記住上次選的學生（liff:lastStudentId）；從 App 清單選的，套用一次就好
export function injectStudent(token: string, pick: { id: number; nonce: number } | null): string {
  return `(function () {
  if (location.origin !== ${JSON.stringify(new URL(API_URL).origin)}) return;
  window.__gcStudentToken = ${JSON.stringify(token)};
  var pick = ${JSON.stringify(pick)};
  try {
    if (pick && localStorage.getItem('gc:studentPick') !== String(pick.nonce)) {
      localStorage.setItem('gc:studentPick', String(pick.nonce));
      localStorage.setItem('liff:lastStudentId', String(pick.id));
    }
  } catch (_) {}
})(); true;`;
}

// 一個分頁裡簽到、買卡、換教室 → 其他分頁要重新載入
const listeners = new Set<(from: StudentTabPath) => void>();
export function onStudentChanged(listener: (from: StudentTabPath) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export const studentChanged = (from: StudentTabPath) => listeners.forEach((l) => l(from));
