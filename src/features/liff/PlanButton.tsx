"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { notifyStudentAppChanged } from "@/lib/liffClient";
import type { StudentPlan } from "@/service/studentPlan";

/**
 * 課表上每一堂的「我會去」；報了整期的人本來就會到，改成「請假」。
 * 只是跟老師說一聲：不扣卡、不用付錢，上課前都能改。
 */
export default function PlanButton({
  idToken,
  studentId,
  periodId,
  plan: initial,
  onChange,
}: {
  idToken: string;
  studentId: number;
  periodId: number;
  plan: StudentPlan;
  onChange: (plan: StudentPlan) => void;
}) {
  const [saving, setSaving] = useState(false);
  const set = async (coming: boolean) => {
    setSaving(true);
    try {
      const res = await fetch("/api/liff/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ studentId, periodId, coming }),
      });
      if (!res.ok) throw new Error(`status ${res.status}`);
      onChange((await res.json()).plan);
      notifyStudentAppChanged();
    } catch (err) {
      console.error("[liff] plan error", err);
      toast.error("沒有存到，請再試一次");
    } finally {
      setSaving(false);
    }
  };

  if (initial === "none") {
    return (
      <Button variant="secondary" size="sm" className="h-11 self-start" isLoading={saving} onClick={() => set(true)}>
        我會去
      </Button>
    );
  }
  if (initial === "term") {
    return (
      <Button variant="ghost" size="sm" className="-ml-3 h-11 self-start text-ink-2" isLoading={saving} onClick={() => set(false)}>
        這堂請假
      </Button>
    );
  }
  return (
    <span className="flex min-h-11 items-center gap-1 text-[15px]">
      {initial === "booked" ? (
        <span className="flex items-center gap-1 font-semibold text-primary-800">
          <Check aria-hidden className="size-4" />
          會去
        </span>
      ) : (
        <span className="font-semibold text-warning-800">已請假</span>
      )}
      <Button
        variant="ghost"
        size="sm"
        className="h-11 text-ink-3"
        isLoading={saving}
        onClick={() => set(initial === "leave")}
      >
        {initial === "booked" ? "不去了" : "取消請假"}
      </Button>
    </span>
  );
}
