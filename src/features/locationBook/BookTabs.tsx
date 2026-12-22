"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/money";
import InfoTip from "@/components/InfoTip";
import {
  ENTRY_LABEL,
  bookTotals,
  classRows,
  monthRows,
  teacherFee,
  venueFee,
  type BookCard,
  type BookEntry,
  type BookSession,
} from "@/lib/locationBook";
import type { LocationBook } from "@/store/slices/locations";
import { RowNo, RowNoHead, Sheet, Sub, TOTAL_ROW, Td, Th, Unset, WIDE } from "./Sheet";

/** 0 寫成「–」，一眼跳過。 */
const money = (n: number) => (Math.round(n) === 0 ? "–" : formatMoney(n));
/** 「$1,200」「−$7,862」：負號放在 $ 前面。 */
const moneySigned = (n: number) => `${n < 0 ? "−" : ""}$${formatMoney(Math.abs(n))}`;
const day = (date: string) => date.slice(5).replace("-", "/");
const sum = <T,>(rows: T[], pick: (row: T) => number) => rows.reduce((total, row) => total + pick(row), 0);

export interface BookFilter {
  month: string;
  className: string;
}
const matches = (f: BookFilter, row: { date: string; className: string | null }) =>
  (!f.month || row.date.startsWith(f.month)) && (!f.className || row.className === f.className);

const Empty = ({ children }: { children: React.ReactNode }) => <p className="px-4 py-10 text-center text-sm text-ink-3">{children}</p>;
const Heading = ({ children }: { children: React.ReactNode }) => (
  <h2 className="px-4 pt-5 pb-2 text-[17px] font-semibold text-ink">{children}</h2>
);

export const OverviewTab = ({ book, filter }: { book: LocationBook; filter: BookFilter }) => {
  const totals = bookTotals(book.entries, book.cards);
  const entries = filter.className ? book.entries.filter((e) => e.className === filter.className) : book.entries;
  const months = monthRows(entries, book.months).filter((r) => !filter.month || r.month === filter.month);
  const classes = classRows(book.sessions.filter((s) => matches(filter, s)));
  const unsplit = book.sessions.filter((s) => !s.lines).length;
  const kpis: { label: string; value: number; tip?: string }[] = [
    { label: "累積收入", value: totals.income },
    { label: "累積支出", value: totals.expense },
    { label: "還沒上完的課", value: totals.owed },
    {
      label: "可以動用",
      value: totals.available,
      tip: "目前結餘 − 還沒上完的課。負的表示：把學生已經付錢、還沒上的課都上完，現在手上的錢會不夠付。",
    },
  ];
  return (
    <>
      <dl className="grid grid-cols-2 border-b border-line lg:grid-cols-5">
        <div className="col-span-2 bg-primary-900 px-4 py-3 text-white lg:col-span-1">
          <dt className="text-sm">目前結餘</dt>
          <dd className="text-[26px] font-semibold leading-9 tabular-nums">${formatMoney(totals.balance)}</dd>
        </div>
        {kpis.map((k, i) => (
          <div key={k.label} className={cn("px-4 py-2.5 lg:border-l lg:border-t-0 lg:border-line lg:py-3", i % 2 === 1 && "border-l border-line", i > 1 && "border-t border-line")}>
            <dt className="flex items-center gap-0.5 text-sm text-ink-2">
              {k.label}
              {k.tip && (
                <InfoTip label={`${k.label}說明`} className="-my-1.5">
                  {k.tip}
                </InfoTip>
              )}
            </dt>
            <dd className={cn("text-xl font-semibold tabular-nums lg:text-[22px] lg:leading-9", k.value < 0 ? "text-warning-800" : "text-ink")}>
              {moneySigned(k.value)}
            </dd>
          </div>
        ))}
      </dl>

      <Heading>每個月</Heading>
      <Sheet label="每個月">
        <thead>
          <tr>
            <Th>月份</Th>
            <Th num>收入</Th>
            <Th num className={WIDE}>教師費</Th>
            <Th num className={WIDE}>場地費</Th>
            <Th num>支出</Th>
            <Th num className={WIDE}>淨現金流</Th>
            <Th num>月底結餘</Th>
          </tr>
        </thead>
        <tbody>
          {months.map((r) => (
            <tr key={r.month}>
              <Td className="tabular-nums">{r.month.replace("-", "/")}</Td>
              <Td num>{money(r.income)}</Td>
              <Td num className={WIDE}>{money(r.teacher)}</Td>
              <Td num className={WIDE}>{money(r.venue)}</Td>
              <Td num>{money(r.expense)}</Td>
              <Td num className={cn(WIDE, r.net < 0 && "text-danger-600")}>{money(r.net)}</Td>
              {/* 只看一個班時課卡收入不在裡面，結餘沒有意義。 */}
              <Td num className="font-semibold">{filter.className ? "–" : formatMoney(r.balance)}</Td>
            </tr>
          ))}
        </tbody>
      </Sheet>

      <Heading>各班別</Heading>
      {classes.length === 0 ? (
        <Empty>這段時間沒有上課。</Empty>
      ) : (
        <Sheet label="各班別">
          <thead>
            <tr>
              <Th>班別</Th>
              <Th num>堂數</Th>
              <Th num>點名收入</Th>
              <Th num className={WIDE}>教師費</Th>
              <Th num className={WIDE}>場地費</Th>
              <Th num>進水庫</Th>
              <Th num className={WIDE}>平均人數</Th>
            </tr>
          </thead>
          <tbody>
            {classes.map((c) => {
              const unset = c.unsplit === c.sessions;
              return (
                <tr key={c.className}>
                  <Td>{c.className}</Td>
                  <Td num>{c.sessions}</Td>
                  <Td num>{money(c.income)}</Td>
                  <Td num className={WIDE}>{unset ? <Unset /> : money(c.teacher)}</Td>
                  <Td num className={WIDE}>{unset ? <Unset /> : money(c.venue)}</Td>
                  <Td num>{unset ? <Unset /> : money(c.remainder)}</Td>
                  <Td num className={WIDE}>{c.averageAttendees.toFixed(1)}</Td>
                </tr>
              );
            })}
          </tbody>
        </Sheet>
      )}
      <p className="px-4 py-4 text-[13px] leading-relaxed text-ink-3">
        老師費和場地費當作上課那天就付了。
        {unsplit > 0 && `有 ${unsplit} 堂還沒設分潤，那幾堂的老師費和場地費沒算進支出。`}
      </p>
    </>
  );
};

export const EntriesTab = ({ entries, filter }: { entries: BookEntry[]; filter: BookFilter }) => {
  let balance = 0;
  const all = entries.map((entry) => ({ ...entry, balance: (balance += entry.amount) }));
  const rows = all.filter((e) => matches(filter, e));
  const before = filter.month ? all.filter((e) => e.date.slice(0, 7) < filter.month).at(-1)?.balance : undefined;
  if (rows.length === 0) return <Empty>這段時間沒有收支。</Empty>;
  const income = sum(rows, (e) => Math.max(e.amount, 0));
  const expense = -sum(rows, (e) => Math.min(e.amount, 0));
  return (
    <Sheet label="收支">
      <thead>
        <tr>
          <RowNoHead />
          <Th>日期</Th>
          <Th>科目</Th>
          <Th className={WIDE}>說明</Th>
          <Th num className="lg:hidden">金額</Th>
          <Th num className={WIDE}>收入</Th>
          <Th num className={WIDE}>支出</Th>
          <Th num>結餘</Th>
        </tr>
      </thead>
      <tbody>
        {before !== undefined && !filter.className && (
          <tr className={TOTAL_ROW}>
            <RowNo />
            <Td />
            <Td>上月結餘</Td>
            <Td className={WIDE} />
            <Td className="lg:hidden" />
            <Td className={WIDE} />
            <Td className={WIDE} />
            <Td num>{formatMoney(before)}</Td>
          </tr>
        )}
        {rows.map((e, i) => (
          <tr key={e.key}>
            <RowNo>{i + 1}</RowNo>
            <Td className="tabular-nums">{day(e.date)}</Td>
            <Td className="lg:whitespace-nowrap">
              {ENTRY_LABEL[e.kind]}
              <Sub>{e.note}</Sub>
            </Td>
            <Td className={WIDE}>{e.note}</Td>
            <Td num className={cn("lg:hidden", e.amount < 0 && "text-danger-600")}>{formatMoney(e.amount)}</Td>
            <Td num className={WIDE}>{e.amount > 0 && formatMoney(e.amount)}</Td>
            <Td num className={cn(WIDE, "text-danger-600")}>{e.amount < 0 && formatMoney(-e.amount)}</Td>
            <Td num>{filter.className ? "–" : formatMoney(e.balance)}</Td>
          </tr>
        ))}
        <tr className={TOTAL_ROW}>
          <RowNo />
          <Td />
          <Td>合計</Td>
          <Td className={WIDE} />
          <Td num className="lg:hidden">{money(income - expense)}</Td>
          <Td num className={WIDE}>{money(income)}</Td>
          <Td num className={WIDE}>{money(expense)}</Td>
          <Td />
        </tr>
      </tbody>
    </Sheet>
  );
};

export const SessionsTab = ({ sessions, filter }: { sessions: BookSession[]; filter: BookFilter }) => {
  const [open, setOpen] = useState<number | null>(null);
  const rows = sessions.filter((s) => matches(filter, s));
  if (rows.length === 0) return <Empty>這段時間沒有上課。</Empty>;
  return (
    <Sheet label="上課">
      <thead>
        <tr>
          <RowNoHead />
          <Th>日期</Th>
          <Th>課程</Th>
          <Th num className={WIDE}>人數</Th>
          <Th num>點名收入</Th>
          <Th num className={WIDE}>教師費</Th>
          <Th num className={WIDE}>場地費</Th>
          <Th num>進水庫</Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((s, i) => {
          const expanded = open === s.periodId;
          const toggle = () => setOpen(expanded ? null : s.periodId);
          return (
            <Fragment key={s.periodId}>
              <tr onClick={toggle} className="cursor-pointer hover:bg-primary-50">
                <RowNo>{i + 1}</RowNo>
                <Td className="whitespace-nowrap">
                  {/* 點擊交給整列；按鈕留給鍵盤和報讀。 */}
                  <button
                    type="button"
                    aria-expanded={expanded}
                    aria-label={`${day(s.date)} ${s.lessonName} 怎麼分`}
                    className="-ml-1 inline-flex cursor-pointer items-center gap-0.5 rounded tabular-nums outline-none focus-visible:ring-[3px] focus-visible:ring-primary-300"
                  >
                    <ChevronRight aria-hidden="true" className={cn("size-4 text-primary-700 transition-transform", expanded && "rotate-90")} />
                    {day(s.date)}
                  </button>
                </Td>
                <Td>
                  {s.lessonName}
                  <Sub>{s.attendeeCount} 人</Sub>
                </Td>
                <Td num className={WIDE}>{s.attendeeCount}</Td>
                <Td num>{money(s.income)}</Td>
                <Td num className={WIDE}>{s.lines ? money(teacherFee(s)!) : <Unset />}</Td>
                <Td num className={WIDE}>{s.lines ? money(venueFee(s)!) : <Unset />}</Td>
                <Td num className={cn(s.remainder && s.remainder.amount < 0 && "text-danger-600")}>
                  {s.remainder ? money(s.remainder.amount) : <Unset />}
                </Td>
              </tr>
              {expanded && <SessionDetail session={s} />}
            </Fragment>
          );
        })}
        <tr className={TOTAL_ROW}>
          <RowNo />
          <Td>合計</Td>
          <Td>{rows.length} 堂</Td>
          <Td num className={WIDE}>{sum(rows, (s) => s.attendeeCount)}</Td>
          <Td num>{money(sum(rows, (s) => s.income))}</Td>
          <Td num className={WIDE}>{money(sum(rows, (s) => teacherFee(s) ?? 0))}</Td>
          <Td num className={WIDE}>{money(sum(rows, (s) => venueFee(s) ?? 0))}</Td>
          <Td num>{money(sum(rows, (s) => s.remainder?.amount ?? 0))}</Td>
        </tr>
      </tbody>
    </Sheet>
  );
};

/** 展開的一堂：每個人分多少；扣到別人收的卡另外標出來。 */
const SessionDetail = ({ session: s }: { session: BookSession }) => {
  const lines = s.lines && s.remainder ? [...s.lines, s.remainder] : null;
  return (
    <tr className="bg-surface">
      <RowNo />
      <td colSpan={7} className="border-b border-line px-4 py-3 lg:pl-8">
        <div className="max-w-[420px] text-sm text-ink-2">
          {lines ? (
            <ul>
              {lines.map((line, i) => (
                <li key={i} className="flex justify-between gap-4 py-1">
                  <span>{line.label}</span>
                  <span className="tabular-nums text-ink">{formatMoney(line.amount)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-1">這門課還沒設定怎麼分。</p>
          )}
          {s.otherCards.length > 0 && (
            <div className="mt-2 border-t border-line pt-2">
              <p className="font-medium text-ink">用到別人收的卡 ${formatMoney(sum(s.otherCards, (c) => c.amount))}</p>
              <p className="text-[13px] text-ink-3">
                {s.otherCards.map((c) => `${c.studentName} ${formatMoney(c.amount)}（${c.holder}）`).join("、")}
              </p>
            </div>
          )}
          <Link href={`/lessons/${s.lessonId}`} className="mt-1 inline-flex min-h-11 items-center font-medium text-primary-800 hover:underline">
            {s.lines ? "打開課程" : "去課程頁設分潤"}
          </Link>
        </div>
      </td>
    </tr>
  );
};

export const CardsTab = ({ cards, ownerName, className }: { cards: BookCard[]; ownerName: string; className: string }) => {
  const rows = cards.filter((c) => !className || c.className === className);
  if (rows.length === 0) return <Empty>沒有還沒上完的課卡或整期。</Empty>;
  return (
    <Sheet label="課卡">
      <thead>
        <tr>
          <RowNoHead />
          <Th>學生</Th>
          <Th className={WIDE}>課卡／整期</Th>
          <Th>誰收的</Th>
          <Th num>剩</Th>
          <Th num>價值</Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((c, i) => (
          <tr key={c.key} className={cn(!c.mine && "bg-accent-50")}>
            <RowNo>{i + 1}</RowNo>
            <Td>
              <Link href={`/students/${c.studentId}`} className="hover:underline">
                {c.studentName}
              </Link>
              <Sub>{c.name}</Sub>
            </Td>
            <Td className={WIDE}>{c.name}</Td>
            <Td>{c.holder}</Td>
            <Td num>
              {c.remaining} / {c.total}
            </Td>
            <Td num>{money(c.value)}</Td>
          </tr>
        ))}
        <tr className={TOTAL_ROW}>
          <RowNo />
          <Td>{ownerName}收的合計</Td>
          <Td className={WIDE} />
          <Td />
          <Td />
          <Td num>{money(sum(rows, (c) => (c.mine ? c.value : 0)))}</Td>
        </tr>
      </tbody>
    </Sheet>
  );
};
