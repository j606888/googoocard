"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown, ChevronLeft, ChevronRight, X } from "lucide-react";
import ResponsiveDialog, { ResponsiveDialogTitle } from "@/components/ResponsiveDialog";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { formatDayLabel } from "./calendarUtils";
import CardRows from "./CardRows";
import { flaggedStudents, otherShares, payRows, sumBy } from "./incomeInsights";
import type { IncomeCard, IncomeLesson, IncomeStudent, IncomeTab } from "./types";

const KIND_LABEL = { card: "課卡", dropIn: "單堂", term: "整期", none: "還沒扣卡" } as const;

/**
 * 點日曆上的一天滑出來的抽屜，內容跟著分頁：課程（每堂怎麼分、每個學生多少）、
 * 課卡（誰收的、歸哪個分部）、付老師（點老師 → 那天的明細，排成可以直接截圖的樣子）。
 */
const DaySheet = ({
  date,
  tab,
  lessons,
  cards,
  keeperIds,
  myTeacherId,
  onClose,
}: {
  date: string;
  tab: Exclude<IncomeTab, "table">;
  lessons: IncomeLesson[];
  cards: IncomeCard[];
  keeperIds: number[];
  myTeacherId: number | null;
  onClose: () => void;
}) => {
  const [teacherId, setTeacherId] = useState<number | null>(null);
  const taken = lessons.filter((l) => l.taken);
  const pay = payRows(taken, myTeacherId);
  const slip = tab === "pay" ? pay.find((p) => p.teacherId === teacherId) : undefined;

  return (
    <ResponsiveDialog
      open
      onClose={onClose}
      desktop="side"
      initialFocus="container"
      className="max-h-[92dvh] p-0 lg:max-h-none lg:w-[480px]"
    >
      <header className="flex items-center gap-1 px-5 pb-1 pt-4 lg:px-6">
        {slip && (
          <Button variant="ghost" size="icon" className="-ml-3" aria-label="回到這天" onClick={() => setTeacherId(null)}>
            <ChevronLeft />
          </Button>
        )}
        <ResponsiveDialogTitle className="min-w-0 flex-1 truncate text-xl font-semibold text-ink">
          {slip ? `${slip.name} · ${formatDayLabel(date)}` : formatDayLabel(date)}
        </ResponsiveDialogTitle>
        <Button variant="ghost" size="icon" className="-mr-3 text-ink-3" aria-label="關閉" onClick={onClose}>
          <X />
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-8 lg:px-6">
        {tab === "lesson" && (
          <>
            <Total label="課程收入" amount={sumBy(taken, (l) => l.revenue)} />
            <ul className="divide-y divide-line">
              {lessons.map((lesson) => (
                <LessonRow key={lesson.periodId} lesson={lesson} startOpen={lessons.length === 1} />
              ))}
            </ul>
          </>
        )}
        {tab === "card" && (
          <>
            <Total label={`賣出 ${cards.length} 張`} amount={sumBy(cards, (c) => c.finalPrice)} />
            <CardRows cards={cards} keeperIds={keeperIds} />
          </>
        )}
        {tab === "pay" && !slip && (
          <PayDay taken={taken} pay={pay} myTeacherId={myTeacherId} onPick={setTeacherId} />
        )}
        {slip && (
          <>
            <Total label="這天分到" amount={slip.amount} />
            {slip.lessons.map(({ lesson, amount, formulas }) => (
              <section key={lesson.periodId} className="mt-2 border-t border-line pt-3">
                <h3 className="flex justify-between gap-3 text-[15px] font-semibold text-ink">
                  <span className="min-w-0 truncate">{lesson.lessonName}</span>
                  <span className="tabular-nums">${formatMoney(amount)}</span>
                </h3>
                <p className="mb-1 text-[13px] tabular-nums text-ink-3">
                  {lesson.attendeeCount} 人到 · 收入 ${formatMoney(lesson.revenue)}，{formulas.join("、")}
                </p>
                <StudentRows students={lesson.students} />
              </section>
            ))}
            <FlagNote lessons={slip.lessons.map((l) => l.lesson)} />
          </>
        )}
      </div>
    </ResponsiveDialog>
  );
};

const Total = ({ label, amount }: { label: string; amount: number }) => (
  <p className="pb-2">
    <span className="block text-[13px] text-ink-3">{label}</span>
    <span className="text-[32px] font-semibold leading-10 tabular-nums text-ink">${formatMoney(amount)}</span>
  </p>
);

const Line = ({ label, note, amount }: { label: ReactNode; note?: string; amount: number }) => (
  <li className="flex min-h-7 items-baseline gap-2 text-[14px] text-ink">
    <span className="min-w-0 flex-1">
      {label}
      {note && <span className="ml-1.5 text-[13px] tabular-nums text-ink-3">{note}</span>}
    </span>
    <span className="font-semibold tabular-nums">${formatMoney(amount)}</span>
  </li>
);

const StudentRows = ({ students }: { students: IncomeStudent[] }) => (
  <ul>
    {students.map((s) => (
      <li key={s.studentId} className="flex min-h-7 items-baseline gap-2 text-[14px] text-ink">
        <span className="min-w-0 flex-1">
          {s.name}
          <span className={cn("ml-1.5 text-[13px]", s.kind === "none" ? "font-semibold text-warning-800" : "text-ink-3")}>
            {s.kind === "term" && !s.present ? "沒來，整期照算" : KIND_LABEL[s.kind]}
          </span>
        </span>
        {s.flag && (
          <span className="shrink-0 rounded-md bg-warning-100 px-1.5 text-[13px] font-medium text-warning-950">{s.flag}</span>
        )}
        <span className="min-w-12 text-right font-semibold tabular-nums">${formatMoney(s.amount)}</span>
      </li>
    ))}
  </ul>
);

const FlagNote = ({ lessons }: { lessons: IncomeLesson[] }) => {
  const rows = flaggedStudents(lessons);
  if (rows.length === 0) return null;
  return (
    <p className="mt-4 rounded-xl bg-warning-100 px-3.5 py-3 text-[14px] leading-6 text-warning-950">
      <b className="block font-semibold">
        {rows.length} 位的錢還沒到這個分部，共 ${formatMoney(sumBy(rows, (r) => r.amount))}
      </b>
      {rows.map((r) => `${r.name} $${formatMoney(r.amount)}（${r.flag}）`).join("、")}。老師費照付。
    </p>
  );
};

const LessonRow = ({ lesson, startOpen }: { lesson: IncomeLesson; startOpen: boolean }) => {
  const [open, setOpen] = useState(startOpen);
  const meta = [
    lesson.time,
    lesson.location?.name,
    lesson.taken ? `${lesson.attendeeCount} 人到` : "還沒點名",
  ].filter(Boolean).join(" · ");
  const title = (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-[15px] font-medium text-ink">{lesson.lessonName}</span>
      <span className="block text-[13px] tabular-nums text-ink-3">{meta}</span>
    </span>
  );
  if (!lesson.taken) return <li className="flex min-h-14 items-center py-2">{title}</li>;

  const pending = lesson.students.some((s) => s.kind === "none");
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="-mx-2 flex min-h-14 w-[calc(100%+1rem)] cursor-pointer items-center gap-2 rounded-xl px-2 py-2 text-left outline-none hover:bg-primary-50 focus-visible:ring-[3px] focus-visible:ring-primary-300"
      >
        {title}
        <span className="text-[17px] font-semibold tabular-nums text-ink">${formatMoney(lesson.revenue)}</span>
        <ChevronDown aria-hidden="true" className={cn("size-4 shrink-0 text-ink-3 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="pb-4">
          {lesson.split ? (
            <ul className="rounded-xl bg-surface px-3.5 py-2">
              {lesson.split.lines.map((line, i) => (
                <Line key={i} label={line.label} note={line.formula} amount={line.amount} />
              ))}
              <Line label={lesson.split.remainder.label} note="剩下的" amount={lesson.split.remainder.amount} />
            </ul>
          ) : (
            <p className="text-[13px] text-ink-3">
              這門課還沒設分潤。
              <Link href={`/lessons/${lesson.lessonId}`} className="font-medium text-primary-800 hover:underline">
                去課程頁設定
              </Link>
            </p>
          )}
          <h4 className="mb-0.5 mt-3 text-[13px] text-ink-3">學生</h4>
          <StudentRows students={lesson.students} />
          {pending && (
            <Link
              href={`/lessons/${lesson.lessonId}/periods/${lesson.periodId}/check-success`}
              className="inline-flex min-h-11 items-center text-[13px] font-semibold text-primary-800 hover:underline lg:min-h-9"
            >
              回到該堂點名頁扣卡
            </Link>
          )}
        </div>
      )}
    </li>
  );
};

const PayDay = ({
  taken,
  pay,
  myTeacherId,
  onPick,
}: {
  taken: IncomeLesson[];
  pay: ReturnType<typeof payRows>;
  myTeacherId: number | null;
  onPick: (teacherId: number) => void;
}) => {
  const { costs, kept } = otherShares(taken);
  const row = "flex min-h-13 items-center gap-2 border-b border-line py-2 text-[15px] text-ink";
  return (
    <>
      <Total label="要付的錢" amount={sumBy(pay, (p) => p.amount) + sumBy(costs, (c) => c.amount)} />
      <ul className="border-t border-line">
        {pay.map((p) => (
          <li key={p.teacherId}>
            <button
              type="button"
              onClick={() => onPick(p.teacherId)}
              className={cn(
                row,
                "w-full cursor-pointer text-left outline-none hover:bg-primary-50 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-primary-300"
              )}
            >
              <span className="min-w-0 flex-1 truncate font-medium">
                {p.name}
                {p.teacherId === myTeacherId && <span className="ml-1.5 text-[13px] font-normal text-ink-3">你自己</span>}
              </span>
              <span className="text-[19px] font-semibold tabular-nums">${formatMoney(p.amount)}</span>
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
            </button>
          </li>
        ))}
        {[...costs, ...kept.map((k) => ({ ...k, label: `留在${k.label}` }))].map((c) => (
          <li key={c.label} className={row}>
            <span className="min-w-0 flex-1">{c.label}</span>
            <span className="font-semibold tabular-nums">${formatMoney(c.amount)}</span>
          </li>
        ))}
      </ul>
      <FlagNote lessons={taken.filter((l) => l.split)} />
    </>
  );
};

export default DaySheet;
