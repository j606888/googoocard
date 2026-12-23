"use client";

import { User } from "lucide-react";
import { postToApp } from "@/lib/inApp";
import { isStudentApp } from "@/lib/liffClient";

/** 只在 App 裡出現：打開原生的帳號頁（切換身分、登出）。只能放在 LiffStudentGate 之後才畫的地方。 */
export default function AppAccountButton() {
  if (!isStudentApp()) return null;
  return (
    <button
      type="button"
      aria-label="帳號"
      onClick={() => postToApp("app:student-account")}
      className="relative flex size-9 shrink-0 items-center justify-center rounded-full bg-white/15 text-white after:absolute after:-inset-1 active:bg-white/25"
    >
      <User className="size-5" aria-hidden />
    </button>
  );
}
