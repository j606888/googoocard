// 還沒打開的外部連結（邀請）。+native-intent 記下來，登入後 app/_layout.tsx 取走
import { useSyncExternalStore } from 'react';

let pending: string | null = null;
const listeners = new Set<() => void>();

export function setPendingLink(path: string | null) {
  pending = path;
  listeners.forEach((l) => l());
}

export function usePendingLink(): string | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => pending,
  );
}
