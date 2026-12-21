"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Settings2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import EmptyState from "@/components/EmptyState";
import Select from "@/components/Select";
import { useGetLocationBookQuery } from "@/store/slices/locations";
import BookSettings from "./BookSettings";
import { CardsTab, EntriesTab, OverviewTab, SessionsTab } from "./BookTabs";

const TABS = [
  { key: "overview", label: "總覽" },
  { key: "entries", label: "收支" },
  { key: "sessions", label: "上課" },
  { key: "cards", label: "課卡" },
] as const;
type Tab = (typeof TABS)[number]["key"];

/**
 * 分部帳（設計稿 A「活頁簿」，2026-12-21 使用者選定）：長得像試算表、只能看。
 * 底下切分頁，上面切月份和班別。帳怎麼算見 `src/service/locationBook.ts`。
 */
const LocationBook = ({ locationId }: { locationId: number }) => {
  // 點名、收款的 mutation 不會 invalidate Location——每次打開、切回來都重抓。
  const { data: book, error, refetch } = useGetLocationBookQuery(locationId, {
    refetchOnMountOrArgChange: true,
    refetchOnFocus: true,
  });
  const [tab, setTab] = useState<Tab>("overview");
  const [month, setMonth] = useState("");
  const [className, setClassName] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  const classNames = useMemo(
    () => [
      ...new Set([...(book?.sessions ?? []), ...(book?.entries ?? []), ...(book?.cards ?? [])].flatMap((r) => r.className ?? [])),
    ],
    [book]
  );

  const pickTab = (next: Tab) => {
    setTab(next);
    bodyRef.current?.scrollTo({ top: 0 });
  };

  const filter = { month, className };
  const forbidden = error && "status" in error && error.status === 403;

  return (
    <div className="-mb-24 flex h-[calc(100dvh-60px)] flex-col bg-white lg:mb-0 lg:h-dvh">
      <header className="flex flex-wrap items-center gap-x-1 border-b border-line px-2 py-1.5 lg:px-4 lg:py-2.5">
        <Button asChild variant="ghost" size="iconSm" className="text-ink-2">
          <Link href="/income" aria-label="回收入頁">
            <ArrowLeft className="size-5" />
          </Link>
        </Button>
        <h1 className="mr-auto text-xl font-semibold text-ink">{book ? `${book.location.name}帳` : "分部帳"}</h1>
        {book?.config && (
          <>
            <div className="order-last flex w-full lg:order-none lg:w-auto">
              {tab !== "cards" && (
                <Select
                  size="plain"
                  aria-label="月份"
                  value={month}
                  onChange={setMonth}
                  options={[
                    { value: "", label: "全部月份" },
                    ...[...book.months].reverse().map((m) => ({ value: m, label: m.replace("-", "/") })),
                  ]}
                />
              )}
              <Select
                size="plain"
                aria-label="班別"
                value={className}
                onChange={setClassName}
                options={[{ value: "", label: "全部班別" }, ...classNames.map((name) => ({ value: name, label: name }))]}
              />
            </div>
            <Button variant="ghost" size="iconSm" aria-label="帳的設定" className="text-ink-2" onClick={() => setSettingsOpen(true)}>
              <Settings2 className="size-5" />
            </Button>
          </>
        )}
      </header>

      <div ref={bodyRef} id="book-panel" role={book?.config ? "tabpanel" : undefined} className="min-h-0 flex-1 overflow-auto overscroll-contain">
        {error && !book ? (
          <p className="px-4 py-10 text-center text-sm text-ink-3">
            {forbidden ? (
              "只有管理員看得到分部帳。"
            ) : (
              <>
                讀取失敗。
                <Button variant="link" onClick={refetch} className="underline">
                  再試一次
                </Button>
              </>
            )}
          </p>
        ) : !book ? (
          <BookSkeleton />
        ) : !book.config ? (
          <EmptyState
            pose="lost"
            title="這個分部還沒開帳"
            description="先設定錢在誰手上、從哪天開始算。"
            action={<Button onClick={() => setSettingsOpen(true)}>開始設定</Button>}
          />
        ) : tab === "overview" ? (
          <OverviewTab book={book} filter={filter} />
        ) : tab === "entries" ? (
          <EntriesTab entries={book.entries} filter={filter} />
        ) : tab === "sessions" ? (
          <SessionsTab sessions={book.sessions} filter={filter} />
        ) : (
          <CardsTab cards={book.cards} ownerName={book.ownerName} className={className} />
        )}
      </div>

      {book?.config && (
        <div
          role="tablist"
          aria-label="分頁"
          className="flex shrink-0 border-t border-line bg-surface lg:px-4"
          style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        >
          {TABS.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              aria-controls="book-panel"
              onClick={() => pickTab(key)}
              className={cn(
                "h-12 flex-1 cursor-pointer border-r border-line text-[15px] outline-none last:border-r-0 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-primary-300 lg:flex-none lg:px-7 lg:last:border-r",
                tab === key ? "bg-white font-semibold text-primary-900 shadow-[inset_0_-3px_var(--color-primary-900)]" : "text-ink-2 hover:bg-band"
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {settingsOpen && book && <BookSettings book={book} onClose={() => setSettingsOpen(false)} />}
    </div>
  );
};

const BookSkeleton = () => (
  <div aria-busy="true" className="px-4 py-5">
    <Skeleton className="h-16 w-full" />
    {[0, 1, 2, 3, 4].map((i) => (
      <Skeleton key={i} className={cn("mt-4 h-5 w-full", i > 2 && "opacity-50")} />
    ))}
  </div>
);

export default LocationBook;
