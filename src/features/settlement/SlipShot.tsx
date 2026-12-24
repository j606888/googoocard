"use client";

import { useEffect } from "react";
import { X } from "lucide-react";
import { formatDayLabel } from "@/features/income/calendarUtils";
import type { payees, SlipSession } from "@/lib/daySettlement";
import { formatMoney, moneyText, signedMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import SlipStudents from "./SlipStudents";

/**
 * 截圖給老師對帳用：上面是付給誰多少，下面每堂來了誰、怎麼付、各算多少，加起來就是公式裡的總收入
 * （2026-12-24 使用者要求，同點名完成頁的「收入明細」）。白底全螢幕，只有右上角關閉；電腦上兩堂並排。
 */
export default function SlipShot({
  date,
  locationName,
  rows,
  sessions,
  total,
  onClose,
}: {
  date: string;
  locationName: string;
  rows: ReturnType<typeof payees>;
  sessions: SlipSession[];
  total: number;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const taken = sessions.filter((s) => s.taken);
  const wide = taken.length > 1;

  return (
    <div role="dialog" aria-modal="true" aria-label="結算單截圖" className="fixed inset-0 z-50 overflow-y-auto bg-white">
      <div className={cn("mx-auto flex w-full max-w-md flex-col px-5 pb-8 pt-3", wide && "lg:max-w-4xl")}>
        <div className="flex items-start justify-between gap-3">
          <h2 className="pt-1.5 text-lg font-bold text-ink">
            {locationName} · {formatDayLabel(date)}
          </h2>
          <button
            type="button"
            aria-label="關閉"
            onClick={onClose}
            className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-ink-3 hover:bg-neutral-100"
          >
            <X className="size-5" />
          </button>
        </div>
        <ul className="mt-3 divide-y divide-line border-t border-neutral-300">
          {rows.map((row) => (
            <li key={row.teacherId} className="py-2.5">
              <div className="flex items-baseline justify-between gap-3 text-base font-semibold text-ink">
                <span className="truncate">{row.name}</span>
                <span className="tabular-nums">{moneyText(row.amount)}</span>
              </div>
              {[
                ...row.parts.map((p) => ({ key: p.lessonName + p.formula, text: `${p.lessonName} · ${p.formula}`, amount: moneyText(p.amount) })),
                ...row.adjustments.map((a) => ({
                  key: a.date,
                  text: `${Number(a.date.slice(5, 7))}/${Number(a.date.slice(8))} 結算後變動`,
                  amount: signedMoney(a.amount),
                })),
              ].map((line) => (
                <p key={line.key} className="flex items-baseline justify-between gap-3 text-[13px] leading-6 text-ink-3">
                  <span className="min-w-0">{line.text}</span>
                  <span className="shrink-0 tabular-nums">{line.amount}</span>
                </p>
              ))}
            </li>
          ))}
        </ul>
        <div className="flex items-baseline justify-between border-t border-neutral-300 pt-2.5 font-bold text-ink">
          <span>一共付</span>
          <span className="text-xl tabular-nums">{moneyText(total)}</span>
        </div>
        <div className={cn("mt-6 grid gap-x-10 gap-y-6", wide && "lg:grid-cols-2")}>
          {taken.map((s) => (
            <section key={s.periodId} aria-label={s.lessonName} className="min-w-0">
              <h3 className="flex items-baseline justify-between gap-3 border-b border-neutral-300 pb-1.5 text-[15px] font-semibold text-ink">
                <span className="min-w-0 truncate">{s.lessonName}</span>
                <span className="shrink-0 text-[13px] font-normal tabular-nums text-ink-3">
                  {s.time} · {s.attendeeCount} 人到
                </span>
              </h3>
              <div className="pt-1.5">
                <SlipStudents students={s.students} />
              </div>
              <p className="mt-1.5 flex items-baseline justify-between border-t border-neutral-300 pt-2 font-bold text-ink">
                <span>總收入</span>
                <span className="tabular-nums">${formatMoney(s.income)}</span>
              </p>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
