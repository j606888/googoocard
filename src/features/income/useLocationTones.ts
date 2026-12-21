"use client";

import { useMemo } from "react";
import { useLocations } from "@/hooks/useLocations";
import { danceStyleHex, danceStyleTones } from "@/lib/danceStyleColors";

/** 收入頁的顏色只代表分部：照分部的排序，第一個綠、第二個橘，之後依序往下。 */
const COLORS = ["green", "orange", "purple", "blue", "pink", "teal"];

/**
 * 實心（`solid`）＝錢算好了、在管錢的人手上；空心（`hollow`）＝還沒到。
 * 沒有分部的是灰色。
 */
export function useLocationTones() {
  const { all } = useLocations();
  return useMemo(() => {
    const color = (id: number | null | undefined) => {
      const index = all.findIndex((l) => l.id === id);
      return index === -1 ? null : COLORS[index % COLORS.length];
    };
    return {
      /** 分部的先後（沒有分部的排最後），給排序用。 */
      order: (id: number | null | undefined) => {
        const index = all.findIndex((l) => l.id === id);
        return index === -1 ? all.length : index;
      },
      dot: (id: number | null | undefined) => danceStyleTones(color(id)).fill,
      solid: (id: number | null | undefined) => danceStyleTones(color(id)).chip,
      hollow: (id: number | null | undefined) => {
        const tones = danceStyleTones(color(id));
        return { ...tones.edge, ...tones.ink, backgroundColor: "#fff" };
      },
      /** 總表的格子底色：金額越高越深（`ratio` 0–1）。 */
      heat: (id: number | null | undefined, ratio: number) => ({
        backgroundColor: `color-mix(in srgb, ${danceStyleHex(color(id))} ${Math.round(12 + 34 * ratio)}%, white)`,
      }),
    };
  }, [all]);
}

export type LocationTones = ReturnType<typeof useLocationTones>;
