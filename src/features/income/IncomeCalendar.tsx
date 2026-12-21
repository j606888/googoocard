"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import SegmentedTabs from "@/components/SegmentedTabs";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { useLocations } from "@/hooks/useLocations";
import { danceStyleMeta } from "@/lib/danceStyleColors";
import { postToApp } from "@/lib/inApp";
import { toTaipeiDateKey } from "@/lib/taipei-date";
import { cn } from "@/lib/utils";
import { useGetIncomeMonthQuery } from "@/store/slices/income";
import { formatDayLabel, monthKeyOf, shiftMonth } from "./calendarUtils";
import CardRows from "./CardRows";
import DaySheet from "./DaySheet";
import { formatMoney, monthLabel } from "./format";
import { cardGroups, cardsToCsv, payRows, sumBy, type CardGroup } from "./incomeInsights";
import MonthGrid, { type DayEntry } from "./MonthGrid";
import type { IncomeCard, IncomeTab } from "./types";
import { useStoredLocation } from "./useStoredLocation";
import WeekTable from "./WeekTable";

const TABS = [
  { value: "lesson", label: "課程" },
  { value: "card", label: "課卡" },
  { value: "pay", label: "付老師" },
  { value: "table", label: "總表" },
] as const;

const CARD_TONE: Record<CardGroup["tone"], string> = {
  first: "bg-primary-100 text-primary-900",
  second: "bg-slate-100 text-slate-700",
  behalf: "bg-warning-100 text-warning-950",
  unpaid: "text-warning-800 ring-1 ring-inset ring-warning-300",
  plain: "bg-primary-100 text-primary-900",
};

/** 依日期分組，保留原本的先後。 */
const groupByDate = <T extends { date: string }>(rows: T[]) => {
  const map = new Map<string, T[]>();
  for (const row of rows) map.set(row.date, [...(map.get(row.date) ?? []), row]);
  return map;
};

/**
 * 收入頁本體（2026-12-22 使用者挑的 B「三本日曆」）：課程／課卡／付老師各一本大月曆，
 * 點一天滑出抽屜看細節；總表另一頁。分部直接按、會記住，四個分頁都跟著篩。
 * 資料一個月一包（`src/service/incomeMonth.ts`），切分頁、切分部都不用再打 API。
 */
export default function IncomeCalendar({
  unpaidCount,
  unpaidTotal,
  onOpenUnpaid,
}: {
  unpaidCount: number;
  unpaidTotal: number;
  onOpenUnpaid: () => void;
}) {
  const { locations } = useLocations();
  const isAdmin = useIsAdmin();
  const [locationId, setLocationId] = useStoredLocation(locations.map((l) => l.id));
  const [tab, setTab] = useState<IncomeTab>("lesson");
  const today = toTaipeiDateKey(new Date());
  const thisMonth = monthKeyOf(today);
  const [month, setMonth] = useState(thisMonth);
  const [openDate, setOpenDate] = useState<string | null>(null);

  // 點名不會讓這包資料失效——每次打開、切回來都重抓。
  const { currentData: data, isError, refetch } = useGetIncomeMonthQuery(month, {
    refetchOnMountOrArgChange: true,
    refetchOnFocus: true,
  });

  const lessons = useMemo(
    () => (data?.lessons ?? []).filter((l) => locationId === null || l.location?.id === locationId),
    [data, locationId]
  );
  const cards = useMemo(
    () => (data?.cards ?? []).filter((c) => locationId === null || c.location?.id === locationId),
    [data, locationId]
  );
  const taken = useMemo(() => lessons.filter((l) => l.taken), [lessons]);
  const keepers = useMemo(() => data?.keepers ?? [], [data]);
  const keeperIds = keepers.map((k) => k.locationId);
  const myTeacherId = data?.myTeacherId ?? null;

  const entries = useMemo(() => {
    const days = new Map<string, DayEntry[]>();
    if (tab === "card") {
      for (const [date, rows] of groupByDate(cards)) {
        days.set(
          date,
          cardGroups(rows, keepers).map((g) => ({
            key: g.key,
            label: g.label,
            amount: formatMoney(g.amount),
            className: CARD_TONE[g.tone],
          }))
        );
      }
      return days;
    }
    for (const [date, rows] of groupByDate(lessons)) {
      const list: DayEntry[] =
        tab === "pay"
          ? payRows(rows, myTeacherId).map((p) => ({
              key: String(p.teacherId),
              label: p.name,
              amount: formatMoney(p.amount),
              className: p.teacherId === myTeacherId ? "bg-primary-100 text-primary-900" : "bg-primary-900 text-white",
            }))
          : rows.map((l) => ({
              key: String(l.periodId),
              label: l.lessonName,
              amount: l.taken ? formatMoney(l.revenue) : null,
              style: l.taken ? danceStyleMeta(l.danceStyle).chip : undefined,
            }));
      if (list.length > 0) days.set(date, list);
    }
    return days;
  }, [tab, lessons, cards, keepers, myTeacherId]);

  const monthPay = payRows(taken, myTeacherId);
  const headline =
    tab === "card"
      ? { label: "課卡收入", amount: sumBy(cards, (c) => (c.isPaid ? c.finalPrice : 0)) }
      : tab === "pay"
        ? { label: "付給老師", amount: sumBy(monthPay, (p) => p.amount) }
        : { label: "課程收入", amount: sumBy(taken, (l) => l.revenue) };

  const changeMonth = (delta: number) => {
    setMonth(shiftMonth(month, delta));
    setOpenDate(null);
  };
  const missingKeepers = locations.filter((l) => !l.hasBook);

  return (
    <div className="flex flex-col">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1 className="text-[28px] font-semibold text-ink lg:text-[26px]">收入</h1>
        {locations.length >= 2 && (
          <SegmentedTabs
            ariaLabel="分部"
            className="max-w-full overflow-x-auto"
            value={String(locationId ?? "all")}
            onChange={(value) => {
              setLocationId(value === "all" ? null : Number(value));
              setOpenDate(null);
            }}
            options={[{ value: "all", label: "所有" }, ...locations.map((l) => ({ value: String(l.id), label: l.name }))]}
          />
        )}
      </div>

      <div className="mt-2 border-b border-line">
        <SegmentedTabs
          variant="underline"
          ariaLabel="看什麼"
          options={TABS}
          value={tab}
          onChange={(next) => {
            setTab(next);
            setOpenDate(null);
          }}
          className="-ml-3.5"
        />
      </div>

      <div className="my-3 flex min-h-11 flex-wrap items-center justify-between gap-x-4">
        <div className="-ml-3 flex items-center">
          <Button
            variant="text"
            size="icon"
            onClick={() => changeMonth(-1)}
            disabled={!data || month <= data.firstMonth}
            aria-label="上個月"
          >
            <ChevronLeft />
          </Button>
          <span className="min-w-[7.5rem] text-center text-[17px] font-semibold tabular-nums text-ink">
            {monthLabel(month)}
          </span>
          <Button variant="text" size="icon" onClick={() => changeMonth(1)} disabled={month >= thisMonth} aria-label="下個月">
            <ChevronRight />
          </Button>
        </div>
        {data ? (
          <p className="text-[13px] text-ink-3">
            {headline.label}{" "}
            <b className="text-xl font-semibold tabular-nums text-ink">${formatMoney(headline.amount)}</b>
          </p>
        ) : (
          !isError && <Skeleton className="h-6 w-28" />
        )}
      </div>

      {tab === "card" && unpaidCount > 0 && (
        <button
          type="button"
          onClick={onOpenUnpaid}
          className="-mx-3 -mt-2 mb-1 flex min-h-11 cursor-pointer items-center gap-1 self-start rounded-xl px-3 text-left text-[15px] font-semibold text-warning-800 outline-none hover:bg-warning-100 focus-visible:ring-[3px] focus-visible:ring-primary-300"
        >
          <span className="tabular-nums">
            {unpaidCount} 張課卡還沒收款，共 ${formatMoney(unpaidTotal)}
          </span>
          <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
        </button>
      )}

      {!data ? (
        isError ? (
          <p role="alert" className="py-6 text-[15px] text-ink-2">
            讀不到收入資料。
            <Button variant="link" onClick={refetch} className="underline">
              再試一次
            </Button>
          </p>
        ) : (
          <Skeleton className="h-[480px] w-full rounded-xl lg:h-[640px]" />
        )
      ) : tab === "table" ? (
        <WeekTable month={month} lessons={taken} />
      ) : (
        <MonthGrid
          month={month}
          today={today}
          entries={entries}
          onOpen={setOpenDate}
          footer={
            tab === "card" ? (
              <CardMonth cards={cards} keepers={keepers} month={month} />
            ) : tab === "pay" && monthPay.length === 0 ? (
              <p className="mt-3 text-[13px] text-ink-3">這個月還沒有要付的錢。在課程頁設好分潤、點完名就會出現。</p>
            ) : null
          }
        />
      )}

      {data && tab === "card" && isAdmin && locations.length >= 2 && missingKeepers.length > 0 && (
        <p className="mt-6 text-[13px] text-ink-3">
          {missingKeepers.map((l) => (
            <Link key={l.id} href={`/income/book/${l.id}`} className="mr-4 inline-flex min-h-11 items-center font-medium text-primary-800 hover:underline lg:min-h-9">
              設定{l.name}的錢歸誰管
            </Link>
          ))}
        </p>
      )}

      {data && openDate && tab !== "table" && (
        <DaySheet
          key={`${tab}-${openDate}`}
          date={openDate}
          tab={tab}
          lessons={lessons.filter((l) => l.date === openDate)}
          cards={cards.filter((c) => c.date === openDate)}
          keeperIds={keeperIds}
          myTeacherId={myTeacherId}
          onClose={() => setOpenDate(null)}
        />
      )}
    </div>
  );
}

/** 課卡月曆下面：這個月的錢在誰手上，和整個月一筆一筆的明細。 */
const CardMonth = ({
  cards,
  keepers,
  month,
}: {
  cards: IncomeCard[];
  keepers: { locationId: number; locationName: string; name: string }[];
  month: string;
}) => {
  if (cards.length === 0) return <p className="mt-3 text-[15px] text-ink-3">這個月沒有人買課卡。</p>;

  const downloadCsv = () => {
    const name = `課卡收入-${month}.csv`;
    const content = cardsToCsv(cards);
    // App 的 WebView 不會下載 blob：把內容交給 App 開分享面板。
    if (postToApp(`app:share-file${JSON.stringify({ name, mime: "text/csv", content })}`)) return;
    const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <ul className="mt-3 flex flex-wrap gap-2" aria-label="課卡的錢在誰手上">
        {cardGroups(cards, keepers).map((g) => (
          <li key={g.key} className={cn("rounded-lg px-2.5 py-1 text-[14px]", CARD_TONE[g.tone])}>
            {g.label} <b className="font-semibold tabular-nums">${formatMoney(g.amount)}</b>
          </li>
        ))}
      </ul>
      <section aria-labelledby="income-cards" className="mt-8 lg:max-w-[640px]">
        <div className="flex min-h-11 items-center justify-between">
          <h2 id="income-cards" className="text-[17px] font-semibold text-ink">
            {Number(month.slice(5))} 月賣出的課卡
          </h2>
          <Button data-in-app="hide" data-in-app-ok="" variant="text" size="sm" onClick={downloadCsv} className="-mr-2 gap-1">
            <Download className="size-4" />
            匯出 CSV
          </Button>
        </div>
        {[...groupByDate(cards)].map(([date, rows]) => (
          <div key={date} className="mt-3">
            <h3 className="text-[13px] font-medium tabular-nums text-ink-3">{formatDayLabel(date)}</h3>
            <CardRows cards={rows} keeperIds={keepers.map((k) => k.locationId)} />
          </div>
        ))}
      </section>
    </>
  );
};
