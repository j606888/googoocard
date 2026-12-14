// 通知設定（GET /api/notification-preferences?v=2）：類別、文字、範例、建議都由網站決定
// （../src/lib/notificationTypes.ts），App 不寫死。列表頁和細節頁共用同一份，改了兩邊一起變。
import { useFocusEffect } from 'expo-router';
import { useCallback, useState, useSyncExternalStore } from 'react';
import { Alert } from 'react-native';

import { api } from './api';
import { useSession } from './session';

export type Scope = 'OFF' | 'MINE' | 'ALL';
export type Pref = {
  type: string;
  group: string;
  label: string;
  scope: Scope;
  options: Scope[];
  optionHints: Partial<Record<Scope, string | null>>;
  recommended: Scope;
  switchOn: Scope;
  example: { title: string; body: string };
  when: string;
  who: string;
  opens: string;
  fallback: string;
};

export const SCOPE_LABELS: Record<Scope, string> = { OFF: '關', MINE: '我的課', ALL: '全教室' };

// epoch：每間教室分開設定，換了教室舊的那份就不能用
let store: { epoch: number; items: Pref[] } | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const write = (next: typeof store) => {
  store = next;
  listeners.forEach((l) => l());
};
const patch = (change: (p: Pref) => Pref) => {
  if (store) write({ ...store, items: store.items.map(change) });
};

const saveFailed = () => Alert.alert('儲存失敗', '請稍後再試');

export function setScope(pref: Pref, scope: Scope) {
  if (scope === pref.scope) return;
  const put = (s: Scope) => patch((p) => (p.type === pref.type ? { ...p, scope: s } : p));
  put(scope);
  api('/api/notification-preferences', { method: 'PUT', body: JSON.stringify({ type: pref.type, scope }) }).catch(() => {
    put(pref.scope);
    saveFailed();
  });
}

export const toggle = (pref: Pref, on: boolean) => setScope(pref, on ? pref.switchOn : 'OFF');

export function resetToRecommended() {
  const before = store;
  patch((p) => ({ ...p, scope: p.recommended }));
  api('/api/notification-preferences', { method: 'DELETE' }).catch(() => {
    write(before);
    saveFailed();
  });
}

/** 每次回到畫面重抓。items 是 null = 還沒抓到；failed = 抓不到而且沒有舊的可以顯示。 */
export function useNotificationPrefs(): { items: Pref[] | null; failed: boolean } {
  const { epoch } = useSession();
  const current = useSyncExternalStore(subscribe, () => store);
  const [failed, setFailed] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      api<{ items: Pref[] }>('/api/notification-preferences?v=2')
        .then((r) => {
          if (cancelled) return;
          setFailed(false);
          write({ epoch, items: r.items });
        })
        .catch(() => {
          if (!cancelled) setFailed(true);
        });
      return () => {
        cancelled = true;
      };
    }, [epoch]),
  );

  const items = current?.epoch === epoch ? current.items : null;
  return { items, failed: failed && !items };
}
