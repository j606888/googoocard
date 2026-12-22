"use client";

import type { ReactNode } from "react";
import { LazyMotion } from "motion/react";

export { AnimatePresence } from "motion/react";
export * as m from "motion/react-m";

/**
 * 動畫引擎（約 30 kB）不放進每一頁的首次載入：`m.*` 只帶很小的殼，
 * 引擎另外一包、頁面一開就在背景抓。用 `m.*` 的地方外面要包一層 <Motion>。
 */
const loadFeatures = () => import("./motionFeatures").then((mod) => mod.default);

// 不等 React 掛載就先開始抓，第一個動畫才不會等。
if (typeof window !== "undefined") void loadFeatures();

export const Motion = ({ children }: { children: ReactNode }) => (
  <LazyMotion features={loadFeatures}>{children}</LazyMotion>
);
