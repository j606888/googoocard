import { useEffect, useState } from "react";

const KEY = "googoocard.income.location";

/** 收入頁選的分部（null = 所有），記在這台裝置上，下次打開還是同一個。 */
export function useStoredLocation(validIds: number[]) {
  const [stored, setStored] = useState<number | null>(null);

  useEffect(() => {
    try {
      setStored(Number(localStorage.getItem(KEY)) || null);
    } catch {
      // 無痕模式之類讀不到就當作「所有」。
    }
  }, []);

  const choose = (id: number | null) => {
    setStored(id);
    try {
      if (id === null) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, String(id));
    } catch {
      // 存不進去只是下次不記得，不影響這次。
    }
  };

  // 換了教室、分部被封存：記住的 id 不在選項裡就退回所有。
  return [stored !== null && validIds.includes(stored) ? stored : null, choose] as const;
}
