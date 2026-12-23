"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import SegmentedTabs from "@/components/SegmentedTabs";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { useLocations } from "@/hooks/useLocations";
import { postToApp } from "@/lib/inApp";
import { toTaipeiDateKey } from "@/lib/taipei-date";
import { useGetIncomeMonthQuery } from "@/store/slices/income";
import { formatDayLabel, monthKeyOf, shiftMonth } from "./calendarUtils";
import CardRows from "./CardRows";
import DaySheet from "./DaySheet";
import { formatMoney, monthLabel } from "./format";
import { HandoverSheet } from "./Handover";
import { byLocation, cardGroups, cardsToCsv, payRows, sumBy } from "./incomeInsights";
import LocationDot from "./LocationDot";
import MonthGrid, { type DayEntry } from "./MonthGrid";
import type { IncomeCard, IncomeLesson, IncomeTab, MoneyKeepers } from "./types";
import { useLocationTones } from "./useLocationTones";
import { useStoredLocation } from "./useStoredLocation";
import WeekTable from "./WeekTable";

const TABS = [
  { value: "lesson", label: "課程" },
  { value: "card", label: "課卡" },
  { value: "pay", label: "付老師" },
  { value: "table", label: "總表" },
] as const;

/** 依日期分組，保留原本的先後。 */
const groupByDate = <T extends { date: string }>(rows: T[]) => {
  const map = new Map<string, T[]>();
  for (const row of rows) map.set(row.date, [...(map.get(row.date) ?? []), row]);
  return map;
};

/**
 * 收入頁本體（2026-12-22 使用者挑的 B「三本日曆」）：課程／課卡／付老師各一本大月曆，
 * 點一天滑出抽屜看細節；總表另一頁。分部直接按、會記住，四個分頁都跟著篩。
 * 顏色只代表分部（`useLocationTones`）。資料一個月一包（`src/service/incomeMonth.ts`），切分頁、切分部都不用再打 API。
 */
export default function IncomeCalendar({
  unpaidCount,
  unpaidTotal,
}: {
  /** 還沒收的錢（課卡＋單堂＋整期）：筆數與總額，點下去到收款頁。 */
  unpaidCount: number;
  unpaidTotal: number;
}) {
  const { locations } = useLocations();
  const isAdmin = useIsAdmin();
  const [locationId, setLocationId] = useStoredLocation(locations.map((l) => l.id));
  const [tab, setTab] = useState<IncomeTab>("lesson");
  const today = toTaipeiDateKey(new Date());
  const thisMonth = monthKeyOf(today);
  const [month, setMonth] = useState(thisMonth);
  const [openDate, setOpenDate] = useState<string | null>(null);
  const [handoverOpen, setHandoverOpen] = useState(false);
  const tones = useLocationTones();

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
  const money: MoneyKeepers = useMemo(
    () => ({ keepers: data?.keepers ?? [], canReceiveFor: data?.canReceiveFor ?? [] }),
    [data]
  );
  const behalf = cards.filter((c) => c.onBehalf);
  const myTeacherId = data?.myTeacherId ?? null;

  const entries = useMemo(() => {
    const days = new Map<string, DayEntry[]>();
    if (tab === "card") {
      for (const [date, rows] of groupByDate(cards)) {
        days.set(
          date,
          cardGroups(rows, money.keepers).map((g) => ({
            key: g.key,
            label: g.label,
            amount: formatMoney(g.amount),
            style: g.solid ? tones.solid(g.locationId) : tones.hollow(g.locationId),
          }))
        );
      }
      return days;
    }
    for (const [date, rows] of groupByDate(lessons)) {
      // 同一天先排完一個分部再排下一個，顏色才不會跳來跳去。
      const list = byLocation(rows, tones.order).flatMap(({ location, items }): DayEntry[] => {
        const key = location?.id ?? "none";
        if (tab !== "pay") {
          return items.map((l) => ({
            key: String(l.periodId),
            label: l.lessonName,
            amount: l.taken ? formatMoney(l.revenue) : null,
            status: "還沒點名",
            style: l.taken ? tones.solid(location?.id) : undefined,
          }));
        }
        const paid: DayEntry[] = payRows(items, myTeacherId).map((p) => ({
          key: `${key}-${p.teacherId}`,
          label: p.name,
          amount: formatMoney(p.amount),
          style: tones.solid(location?.id),
        }));
        return items.some((l) => l.taken && !l.split)
          ? [...paid, { key: `${key}-unsplit`, label: `${location?.name ?? ""}未設分潤`, amount: null }]
          : paid;
      });
      if (list.length > 0) days.set(date, list);
    }
    return days;
  }, [tab, lessons, cards, money, myTeacherId, tones]);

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
            options={[
              { value: "all", label: "所有" },
              ...locations.map((l) => ({
                value: String(l.id),
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <LocationDot id={l.id} />
                    {l.name}
                  </span>
                ),
              })),
            ]}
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

      {/* 還沒收的錢四個分頁都提醒（明細在收款頁）；代收轉交只跟課卡有關。 */}
      {(unpaidCount > 0 || (tab === "card" && behalf.length > 0)) && (
        <div className="-mx-3 -mt-2 mb-1 flex flex-wrap">
          {tab === "card" && behalf.length > 0 && (
            <NoticeButton onClick={() => setHandoverOpen(true)}>
              {behalf.length} 張代收還沒轉交，共 ${formatMoney(sumBy(behalf, (c) => c.finalPrice))}
            </NoticeButton>
          )}
          {unpaidCount > 0 && (
            <Link href="/payments" className={NOTICE_CLASS}>
              <span className="tabular-nums">
                {unpaidCount} 筆還沒收，共 ${formatMoney(unpaidTotal)}
              </span>
              <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
            </Link>
          )}
        </div>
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
              <CardMonth cards={cards} money={money} month={month} />
            ) : tab === "pay" ? (
              <PayMonth taken={taken} myTeacherId={myTeacherId} />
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
          money={money}
          myTeacherId={myTeacherId}
          onClose={() => setOpenDate(null)}
        />
      )}
      {handoverOpen && <HandoverSheet cards={behalf} money={money} onClose={() => setHandoverOpen(false)} />}
    </div>
  );
}

const NOTICE_CLASS =
  "flex min-h-11 cursor-pointer items-center gap-1 rounded-xl px-3 text-left text-[15px] font-semibold text-warning-800 outline-none hover:bg-neutral-100 focus-visible:ring-[3px] focus-visible:ring-primary-300";

const NoticeButton = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button type="button" onClick={onClick} className={NOTICE_CLASS}>
    <span className="tabular-nums">{children}</span>
    <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
  </button>
);

/** 付老師月曆下面：這個月每個分部要付誰多少，和還沒設分潤（所以名單上看不到老師）的課。 */
const PayMonth = ({ taken, myTeacherId }: { taken: IncomeLesson[]; myTeacherId: number | null }) => {
  const tones = useLocationTones();
  if (taken.length === 0) return <p className="mt-3 text-[13px] text-ink-3">這個月還沒有點過名的課。</p>;
  return (
    <section aria-label="這個月付給誰" className="mt-6 grid gap-4 lg:grid-cols-2">
      {byLocation(taken, tones.order).map(({ location, items }) => {
        const unsplit = [...new Map(items.filter((l) => !l.split).map((l) => [l.lessonId, l])).values()];
        const pay = payRows(items, myTeacherId);
        return (
          <div key={location?.id ?? "none"} className="rounded-2xl border border-line px-4 py-3">
            <h2 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
              <LocationDot id={location?.id} />
              {location?.name ?? "未設分部"}這個月付給
            </h2>
            <ul className="mt-1">
              {pay.map((p) => (
                <li key={p.teacherId} className="flex min-h-9 items-center justify-between gap-3 text-[15px] text-ink">
                  {p.name}
                  <b className="font-semibold tabular-nums">${formatMoney(p.amount)}</b>
                </li>
              ))}
            </ul>
            {unsplit.length > 0 && (
              <p className="text-[13px] leading-6 text-ink-3">
                還沒設分潤，看不到要付誰：
                {unsplit.map((l) => (
                  <Link key={l.lessonId} href={`/lessons/${l.lessonId}`} className="mr-3 inline-block font-medium text-primary-800 hover:underline">
                    {l.lessonName}
                  </Link>
                ))}
              </p>
            )}
          </div>
        );
      })}
    </section>
  );
};

/** 課卡月曆下面：這個月的錢在誰手上，和整個月一筆一筆的明細。 */
const CardMonth = ({ cards, money, month }: { cards: IncomeCard[]; money: MoneyKeepers; month: string }) => {
  const tones = useLocationTones();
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
        {cardGroups(cards, money.keepers).map((g) => (
          <li
            key={g.key}
            className="rounded-lg border border-transparent px-2.5 py-1 text-[14px]"
            style={g.solid ? tones.solid(g.locationId) : tones.hollow(g.locationId)}
          >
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
            <CardRows cards={rows} money={money} />
          </div>
        ))}
      </section>
    </>
  );
};
