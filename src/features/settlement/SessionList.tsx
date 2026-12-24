"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import type { SlipSession } from "@/lib/daySettlement";
import { formatMoney, moneyText } from "@/lib/money";
import { cn } from "@/lib/utils";
import SlipStudents from "./SlipStudents";

const KINDS = [
  ["dropIn", "單堂"],
  ["card", "課卡"],
  ["term", "整期"],
] as const;

/** 「單堂 $800 · 課卡 $1,200」：0 的不寫。 */
const incomeNote = (s: SlipSession) =>
  KINDS.filter(([kind]) => s.byKind[kind] > 0)
    .map(([kind, label]) => `${label} $${formatMoney(s.byKind[kind])}`)
    .join(" · ");

/** 每堂賺多少：收入從哪來、分給誰、最後剩多少。點一堂展開。 */
export default function SessionList({ sessions, income }: { sessions: SlipSession[]; income: number }) {
  return (
    <section aria-labelledby="slip-sessions" className="mt-8">
      <div className="flex items-baseline justify-between">
        <h2 id="slip-sessions" className="text-[17px] font-semibold text-ink">
          每堂怎麼算
        </h2>
        <span className="text-[13px] tabular-nums text-ink-2">收入 ${formatMoney(income)}</span>
      </div>
      <ul className="mt-1 divide-y divide-line">
        {sessions.map((s) => (
          <SessionRow key={s.periodId} session={s} />
        ))}
      </ul>
    </section>
  );
}

const SessionRow = ({ session: s }: { session: SlipSession }) => {
  const [open, setOpen] = useState(false);
  const title = (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-[15px] font-medium text-ink">{s.lessonName}</span>
      <span className="block text-[13px] tabular-nums text-ink-3">
        {s.time} · {s.taken ? `${s.attendeeCount} 人到` : "還沒點名"}
        {s.unpaid.length > 0 && <span className="text-warning-800"> · {s.unpaid.length} 人還沒付</span>}
      </span>
    </span>
  );
  if (!s.taken) {
    return (
      <li>
        <Link href={`/lessons/${s.lessonId}/periods/${s.periodId}/check`} className="flex min-h-14 items-center gap-3 py-2">
          {title}
          <span className="shrink-0 text-[15px] font-semibold text-primary-800">點名</span>
        </Link>
      </li>
    );
  }
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-14 w-full cursor-pointer items-center gap-2 rounded-lg py-2 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-primary-300"
      >
        {title}
        <span className="text-[15px] font-semibold tabular-nums text-ink">${formatMoney(s.income)}</span>
        <ChevronDown aria-hidden="true" className={cn("size-4 shrink-0 text-ink-3 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="pb-3 text-[14px] leading-7 text-ink-2">
          <SlipStudents students={s.students} />
          <p className="mb-2 mt-1 flex items-baseline justify-between gap-3 border-t border-line pt-1 font-semibold text-ink">
            <span className="min-w-0">
              這堂收入 <span className="text-[13px] font-normal tabular-nums text-ink-3">{incomeNote(s)}</span>
            </span>
            <span className="shrink-0 tabular-nums">${formatMoney(s.income)}</span>
          </p>
          {s.lines && s.remainder ? (
            <ul>
              {s.lines.map((line, i) => (
                <li key={i} className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0">
                    {line.label} <span className="text-[13px] text-ink-3">{line.formula}</span>
                  </span>
                  <span className="shrink-0 tabular-nums">−${formatMoney(line.amount)}</span>
                </li>
              ))}
              <li className="flex items-baseline justify-between gap-3 font-semibold text-ink">
                <span>剩下（{s.remainder.label}）</span>
                <span className="tabular-nums">
                  {moneyText(s.remainder.amount)}
                </span>
              </li>
            </ul>
          ) : (
            <p>
              還沒設分潤，不知道要分給誰。
              <Link href={`/lessons/${s.lessonId}`} className="font-medium text-primary-800 hover:underline">
                去課程頁設定
              </Link>
            </p>
          )}
          {s.unpaid.length > 0 && <p className="text-[13px] text-ink-3">未付的照樣算進收入，老師費照付。</p>}
        </div>
      )}
    </li>
  );
};
