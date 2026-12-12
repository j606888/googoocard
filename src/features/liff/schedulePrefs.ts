"use client";

import { useCallback, useState } from "react";

/**
 * LIFF「課表」的設定——清單／月曆，以及每間教室各自的舞種、分部、我的課——記在這支手機上，
 * 下次打開維持上次的選擇。舞種連名字一起記：那個月剛好沒有這個舞種時，篩選鈕還是畫得出來。
 */
export type ScheduleView = "list" | "month";
export type ClassroomSchedulePrefs = {
  style: { id: number; name: string } | null;
  locationId: number | null;
  mine: boolean;
};
export type SchedulePrefs = { view: ScheduleView; classrooms: Record<string, ClassroomSchedulePrefs> };

const KEY = "liff:schedulePrefs";
export const DEFAULT_CLASSROOM_PREFS: ClassroomSchedulePrefs = { style: null, locationId: null, mine: false };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** Whatever was stored → valid prefs; anything unreadable falls back to the defaults. */
export function parseSchedulePrefs(raw: string | null): SchedulePrefs {
  let saved: unknown = null;
  try {
    saved = JSON.parse(raw ?? "null");
  } catch {
    // Corrupt storage — start over.
  }
  const prefs: SchedulePrefs = { view: "list", classrooms: {} };
  if (!isObject(saved)) return prefs;
  if (saved.view === "month") prefs.view = "month";
  if (isObject(saved.classrooms)) {
    for (const [id, c] of Object.entries(saved.classrooms)) {
      if (!isObject(c)) continue;
      const style = c.style;
      prefs.classrooms[id] = {
        style:
          isObject(style) && typeof style.id === "number" && typeof style.name === "string"
            ? { id: style.id, name: style.name }
            : null,
        locationId: typeof c.locationId === "number" ? c.locationId : null,
        mine: c.mine === true,
      };
    }
  }
  return prefs;
}

export function useSchedulePrefs() {
  const [prefs, setPrefs] = useState<SchedulePrefs>(() => {
    try {
      return parseSchedulePrefs(localStorage.getItem(KEY));
    } catch {
      return parseSchedulePrefs(null);
    }
  });

  const save = useCallback((next: SchedulePrefs) => {
    setPrefs(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Storage unavailable — the choice just won't survive a reload.
    }
  }, []);

  const setView = (view: ScheduleView) => save({ ...prefs, view });
  const setClassroomPrefs = (classroomId: number, patch: Partial<ClassroomSchedulePrefs>) =>
    save({
      ...prefs,
      classrooms: {
        ...prefs.classrooms,
        [classroomId]: { ...(prefs.classrooms[classroomId] ?? DEFAULT_CLASSROOM_PREFS), ...patch },
      },
    });

  return { prefs, setView, setClassroomPrefs };
}
