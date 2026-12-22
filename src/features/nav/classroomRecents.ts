/** 切換教室選單的「最近用過」：只記在這台裝置的 localStorage，不動資料庫。 */
const STORAGE_KEY = "classroom-last-used";

export type LastUsed = Record<string, number>;

export const readLastUsed = (): LastUsed => {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    return typeof parsed === "object" && parsed !== null ? (parsed as LastUsed) : {};
  } catch {
    return {};
  }
};

/** 切換教室時記一筆：離開的和要去的都算「最近用過」。只存在這台裝置。 */
export const markClassroomsUsed = (...ids: (number | null | undefined)[]) => {
  try {
    const lastUsed = readLastUsed();
    const now = Date.now();
    // 要去的那間排在離開的那間前面。
    ids.forEach((id, index) => {
      if (id != null) lastUsed[id] = now - (ids.length - 1 - index);
    });
    localStorage.setItem(STORAGE_KEY, JSON.stringify(lastUsed));
  } catch {
    // 存不了（無痕模式）就照原本的順序，不影響切換。
  }
};

/**
 * 最近用過的排上面（越近越前），沒用過的在分隔線下面——測試用、很少進去的教室
 * 不會跟每天在用的排在一起被按錯。純函式，方便測。
 */
export const splitClassrooms = <T extends { id: number }>(classrooms: T[], lastUsed: LastUsed) => {
  const recent = classrooms
    .filter((c) => lastUsed[c.id] != null)
    .sort((a, b) => lastUsed[b.id] - lastUsed[a.id]);
  const rest = classrooms.filter((c) => lastUsed[c.id] == null);
  return { recent, rest };
};
