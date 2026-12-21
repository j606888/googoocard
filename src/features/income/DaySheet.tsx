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
import { byLocation, flaggedStudents, otherShares, payRows, sumBy } from "./incomeInsights";
import LocationDot from "./LocationDot";
import type { IncomeCard, IncomeLesson, IncomeStudent, IncomeTab, MoneyKeepers } from "./types";
import { useLocationTones } from "./useLocationTones";

const KIND_LABEL = { card: "課卡", dropIn: "單堂", term: "整期", none: "還沒扣卡" } as const;

/**
 * 點日曆上的一天滑出來的抽屜，內容跟著分頁：課程（每堂怎麼分、每個學生多少）、
 * 課卡（誰收的、歸哪個分部、代收的錢到了沒）、付老師（分部各一本帳；點老師 → 那天的明細，
 * 排成可以直接截圖的樣子）。
 */
const DaySheet = ({
  date,
  tab,
  lessons,
  cards,
  money,
  myTeacherId,
  onClose,
}: {
  date: string;
  tab: Exclude<IncomeTab, "table">;
  lessons: IncomeLesson[];
  cards: IncomeCard[];
  money: MoneyKeepers;
  myTeacherId: number | null;
  onClose: () => void;
}) => {
  const [picked, setPicked] = useState<{ locationId: number | null; teacherId: number } | null>(null);
  const { order } = useLocationTones();
  const taken = lessons.filter((l) => l.taken);
  const payByLocation = byLocation(taken, order).map((group) => ({ ...group, pay: payRows(group.items, myTeacherId) }));
  const slipGroup = picked && payByLocation.find((g) => (g.location?.id ?? null) === picked.locationId);
  const slip = slipGroup?.pay.find((p) => p.teacherId === picked?.teacherId);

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
          <Button variant="ghost" size="icon" className="-ml-3" aria-label="回到這天" onClick={() => setPicked(null)}>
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
            <ul className="space-y-3">
              {byLocation(lessons, order).flatMap((group) => group.items).map((lesson) => (
                <LessonRow key={lesson.periodId} lesson={lesson} startOpen={lessons.length === 1} />
              ))}
            </ul>
          </>
        )}
        {tab === "card" && (
          <>
            <Total label={`賣出 ${cards.length} 張`} amount={sumBy(cards, (c) => c.finalPrice)} />
            <CardRows cards={cards} money={money} />
          </>
        )}
        {tab === "pay" && !slip && (
          <PayDay groups={payByLocation} myTeacherId={myTeacherId} onPick={setPicked} />
        )}
        {slip && (
          <>
            <Total label={slipGroup?.location ? `${slipGroup.location.name} · 這天分到` : "這天分到"} amount={slip.amount} />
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

/** 明細的一小段：左邊寫這段是什麼、右邊是小計，下面一列一列加起來就是它。 */
const Part = ({ title, amount, children }: { title: string; amount: number; children: ReactNode }) => (
  <div className="border-t border-line px-4 pb-3 pt-3">
    <h4 className="mb-1 flex items-baseline justify-between gap-2 text-[13px] font-semibold text-ink-2">
      {title}
      <span className="tabular-nums">共 ${formatMoney(amount)}</span>
    </h4>
    {children}
  </div>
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

/**
 * 一堂課一張卡片，展開的明細都在同一個框裡：先是錢從哪些學生來、再是分給誰，
 * 兩段的小計都等於右上角那個數字。
 */
const LessonRow = ({ lesson, startOpen }: { lesson: IncomeLesson; startOpen: boolean }) => {
  const [open, setOpen] = useState(startOpen);
  const title = (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-[16px] font-semibold text-ink">{lesson.lessonName}</span>
      <span className="flex items-center gap-1.5 text-[13px] tabular-nums text-ink-3">
        {lesson.location && (
          <>
            <LocationDot id={lesson.location.id} />
            {`${lesson.location.name} · `}
          </>
        )}
        {`${lesson.time} · ${lesson.taken ? `${lesson.attendeeCount} 人到` : "還沒點名"}`}
      </span>
    </span>
  );
  const box = "overflow-hidden rounded-2xl border border-line bg-white";
  if (!lesson.taken) return <li className={cn(box, "flex min-h-16 items-center px-4 py-2.5")}>{title}</li>;

  const pending = lesson.students.some((s) => s.kind === "none");
  return (
    <li className={box}>
      <button
        type="button"
        aria-expanded={open}
        onClick={(event) => {
          // 滑鼠點完放掉焦點，免得之後按鍵冒出一圈框（同 SegmentedTabs）。
          if (event.detail !== 0) event.currentTarget.blur();
          setOpen(!open);
        }}
        className="flex min-h-16 w-full cursor-pointer items-center gap-2 rounded-2xl px-4 py-2.5 text-left outline-none hover:bg-neutral-50 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-primary-300"
      >
        {title}
        <span className="text-[19px] font-semibold tabular-nums text-ink">${formatMoney(lesson.revenue)}</span>
        <ChevronDown aria-hidden="true" className={cn("size-4 shrink-0 text-ink-3 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <>
          <Part title={`學生付的（${lesson.students.length} 位）`} amount={lesson.revenue}>
            <StudentRows students={lesson.students} />
            {pending && (
              <Link
                href={`/lessons/${lesson.lessonId}/periods/${lesson.periodId}/check-success`}
                className="inline-flex min-h-11 items-center text-[13px] font-semibold text-primary-800 hover:underline lg:min-h-9"
              >
                回到該堂點名頁扣卡
              </Link>
            )}
          </Part>
          {lesson.split ? (
            <Part title="分給" amount={lesson.revenue}>
              <ul>
                {lesson.split.lines.map((line, i) => (
                  <Line key={i} label={line.label} note={line.formula} amount={line.amount} />
                ))}
                <Line label={lesson.split.remainder.label} note="剩下的" amount={lesson.split.remainder.amount} />
              </ul>
            </Part>
          ) : (
            <p className="border-t border-line px-4 py-3 text-[13px] text-ink-3">
              還沒設分潤，所以不知道要分給誰。
              <Link href={`/lessons/${lesson.lessonId}`} className="font-medium text-primary-800 hover:underline">
                去課程頁設定
              </Link>
            </p>
          )}
        </>
      )}
    </li>
  );
};

/** 要付的錢：一個分部一框（兩邊各付各的），還沒設分潤的課也列出來，才知道名單少了誰。 */
const PayDay = ({
  groups,
  myTeacherId,
  onPick,
}: {
  groups: { location: IncomeLesson["location"]; items: IncomeLesson[]; pay: ReturnType<typeof payRows> }[];
  myTeacherId: number | null;
  onPick: (picked: { locationId: number | null; teacherId: number }) => void;
}) => {
  const sections = groups.map((group) => {
    const shares = otherShares(group.items);
    return { ...group, ...shares, due: sumBy(group.pay, (p) => p.amount) + sumBy(shares.costs, (c) => c.amount) };
  });
  const row = "flex min-h-12 items-center gap-2 px-4 py-2 text-[15px] text-ink";
  return (
    <>
      <Total label="要付的錢" amount={sumBy(sections, (s) => s.due)} />
      <div className="space-y-3">
        {sections.map(({ location, items, pay, costs, kept, due }) => (
          <section key={location?.id ?? "none"} className="overflow-hidden rounded-2xl border border-line">
            <h3 className="flex min-h-12 items-center gap-2 px-4 text-[15px] font-semibold text-ink">
              <LocationDot id={location?.id} />
              <span className="flex-1">{location?.name ?? "未設分部"}</span>
              {due > 0 && <span className="tabular-nums">共 ${formatMoney(due)}</span>}
            </h3>
            <ul className="divide-y divide-line border-t border-line">
              {pay.map((p) => (
                <li key={p.teacherId}>
                  <button
                    type="button"
                    onClick={() => onPick({ locationId: location?.id ?? null, teacherId: p.teacherId })}
                    className={cn(
                      row,
                      "w-full cursor-pointer text-left outline-none hover:bg-neutral-50 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-primary-300"
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {p.name}
                      {p.teacherId === myTeacherId && <span className="ml-1.5 text-[13px] font-normal text-ink-3">你自己</span>}
                    </span>
                    <span className="text-[17px] font-semibold tabular-nums">${formatMoney(p.amount)}</span>
                    <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
                  </button>
                </li>
              ))}
              {costs.map((c) => (
                <li key={c.label} className={row}>
                  <span className="min-w-0 flex-1">{c.label}</span>
                  <span className="mr-6 font-semibold tabular-nums">${formatMoney(c.amount)}</span>
                </li>
              ))}
              {kept.map((k) => (
                <li key={`kept-${k.label}`} className={cn(row, "text-ink-3")}>
                  <span className="min-w-0 flex-1">留在{k.label}，不用付</span>
                  <span className="mr-6 tabular-nums">${formatMoney(k.amount)}</span>
                </li>
              ))}
              {items
                .filter((l) => !l.split)
                .map((l) => (
                  <li key={l.periodId}>
                    <Link
                      href={`/lessons/${l.lessonId}`}
                      className={cn(row, "outline-none hover:bg-neutral-50 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-primary-300")}
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {l.lessonName}
                        <span className="ml-1.5 text-[13px] text-ink-3">還沒設分潤</span>
                      </span>
                      <span className="text-[13px] font-semibold text-primary-800">去設定</span>
                      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
                    </Link>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
      <FlagNote lessons={groups.flatMap((g) => g.items).filter((l) => l.split)} />
    </>
  );
};

export default DaySheet;
