"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Navbar from "@/features/Navbar";
import SegmentedTabs from "@/components/SegmentedTabs";
import StatusTag from "@/components/StatusTag";
import EmptyState from "@/components/EmptyState";
import { AvatarImg } from "@/components/StudentAvatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatMoney } from "@/lib/money";
import { studentDetailHref } from "@/lib/studentNav";
import { toTaipeiDateKey, toTaipeiMonthKey } from "@/lib/taipei-date";
import { useGetTodosQuery } from "@/store/slices/todos";
import { useGetConfirmedPaymentsQuery } from "@/store/slices/payments";
import ConfirmPaymentDrawer, { type ConfirmPaymentTarget } from "@/features/students/ConfirmPaymentDrawer";
import { formatDayLabel, shiftMonth } from "@/features/income/calendarUtils";
import { monthLabel } from "@/features/income/format";
import { holderNote, sumAmount, unpaidGroups, type UnpaidItem } from "./payments";

type Tab = "unpaid" | "confirmed";

/** 欠超過這麼多天，天數標成紅的（同待處理鈴鐺）。 */
const OVERDUE_DAYS = 7;
const METHOD_LABEL = { CASH: "現金", TRANSFER: "轉帳" } as const;

/**
 * 收款（設計稿 Ops9）：誰還沒付、錢收到了沒，一頁看完。
 *  - 還沒付：課卡＋單堂＋整期排在一起，「今天下課要收」在上、「之前欠的」在下，就地確認收款。
 *    資料是全教室的待處理（`getTodos`），不另外查。
 *  - 已確認：這個月收到的每一筆、錢在誰手上。
 * 從收入頁、今天頁、鈴鐺進來；`?tab=confirmed` 直接開已確認。
 */
export default function PaymentsScreen({ initialTab = "unpaid" }: { initialTab?: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [paying, setPaying] = useState<ConfirmPaymentTarget | null>(null);
  // 學生在 LINE 買卡、選單堂不會觸發這頁的 mutation，切回來就重抓。
  const { data: todos, isError, refetch } = useGetTodosQuery("all", { refetchOnFocus: true });
  const groups = useMemo(() => (todos ? unpaidGroups(todos, new Date()) : null), [todos]);
  const unpaidCount = groups ? groups.today.length + groups.earlier.length : 0;

  return (
    <>
      <Navbar />
      <div className="flex w-full flex-col px-5 pb-10 pt-2 lg:max-w-[760px] lg:px-12 lg:pt-9">
        <Link
          href="/income"
          className="-ml-1.5 flex min-h-11 w-fit items-center gap-0.5 rounded-lg pr-2 text-[15px] text-ink-2 hover:text-ink"
        >
          <ChevronLeft aria-hidden="true" className="size-5" />
          收入
        </Link>
        <h1 className="text-[28px] font-semibold leading-9 text-ink lg:text-[26px]">收款</h1>
        <SegmentedTabs
          ariaLabel="收款分頁"
          className="mt-3.5"
          fill
          value={tab}
          onChange={setTab}
          options={[
            { value: "unpaid", label: "還沒付", hint: unpaidCount > 0 ? unpaidCount : undefined },
            { value: "confirmed", label: "已確認" },
          ]}
        />

        {tab === "confirmed" ? (
          <ConfirmedTab />
        ) : !groups ? (
          isError ? (
            <p role="alert" className="py-6 text-[15px] text-ink-2">
              讀不到收款資料。
              <Button variant="link" onClick={refetch} className="underline">
                再試一次
              </Button>
            </p>
          ) : (
            <RowsSkeleton />
          )
        ) : unpaidCount === 0 && groups.upcoming.length === 0 ? (
          <EmptyState
            kind="page"
            pose="happy"
            className="mt-6"
            title="錢都收齊了"
            description="學生在 LINE 買卡、選單堂，都會先出現在這裡。"
          />
        ) : (
          <>
            <UnpaidGroup id="unpaid-today" title="今天下課要收" items={groups.today} onPay={setPaying} />
            <UnpaidGroup id="unpaid-earlier" title="之前欠的" items={groups.earlier} showDays onPay={setPaying} />
            <UnpaidGroup id="unpaid-upcoming" title="還沒開課" items={groups.upcoming} onPay={setPaying} />
            <p className="mt-5 text-[13px] leading-5 text-ink-3">
              學生在 LINE 買卡、選單堂，都先進這裡；你按「確認收款」才算收到。
            </p>
          </>
        )}
      </div>
      <ConfirmPaymentDrawer target={paying} onClose={() => setPaying(null)} />
    </>
  );
}

const SectionHeading = ({ id, title, note }: { id: string; title: string; note?: string }) => (
  <div className="mt-7 flex items-baseline justify-between gap-3">
    <h2 id={id} className="text-[17px] font-semibold text-ink">
      {title}
    </h2>
    {note && <span className="text-[13px] tabular-nums text-ink-2">{note}</span>}
  </div>
);

const UnpaidGroup = ({
  id,
  title,
  items,
  showDays,
  onPay,
}: {
  id: string;
  title: string;
  items: UnpaidItem[];
  /** 「之前欠的」才標欠了幾天。 */
  showDays?: boolean;
  onPay: (target: ConfirmPaymentTarget) => void;
}) => {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby={id}>
      <SectionHeading id={id} title={title} note={`$${formatMoney(sumAmount(items))}`} />
      <ul className="mt-1">
        {items.map((item) => (
          <li key={item.key} className="flex min-h-16 items-center gap-3 border-b border-line py-2">
            <AvatarImg src={item.student.avatarUrl} alt="" className="size-9 shrink-0 rounded-full object-cover" />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2">
                <Link
                  href={studentDetailHref(item.student.id, "/payments")}
                  className="truncate text-[15px] font-medium text-ink hover:underline"
                >
                  {item.student.name}
                </Link>
                {showDays && (
                  <StatusTag tone={item.days > OVERDUE_DAYS ? "danger" : "warning"}>{item.days} 天</StatusTag>
                )}
              </p>
              <p className="truncate text-[13px] text-ink-2">{item.what}</p>
            </div>
            <span className="shrink-0 text-[15px] font-semibold tabular-nums text-ink">
              ${formatMoney(item.amount)}
            </span>
            <Button
              size="sm"
              className="min-h-11 shrink-0 lg:min-h-9"
              aria-label={`確認收款：${item.student.name} ${item.what}`}
              onClick={() => onPay(item.target)}
            >
              確認收款
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
};

const RowsSkeleton = () => (
  <div className="mt-8 divide-y divide-line" aria-busy="true" aria-label="載入中">
    {[0, 1, 2, 3].map((i) => (
      <div key={i} className="flex min-h-16 items-center gap-3 py-2">
        <Skeleton className="size-9 shrink-0 rounded-full" />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-3 w-36" />
        </div>
        <Skeleton className="h-4 w-14 shrink-0" />
      </div>
    ))}
  </div>
);

/** 已確認：這個月（依確認收款那天）收到的每一筆，上面先講錢在誰手上。 */
const ConfirmedTab = () => {
  const thisMonth = toTaipeiMonthKey(new Date());
  const [month, setMonth] = useState(thisMonth);
  const { currentData: data, isError, refetch } = useGetConfirmedPaymentsQuery(month, {
    refetchOnMountOrArgChange: true,
  });
  const byDay = useMemo(() => {
    const days = new Map<string, NonNullable<typeof data>["items"]>();
    for (const item of data?.items ?? []) {
      const key = toTaipeiDateKey(new Date(item.paidAt));
      days.set(key, [...(days.get(key) ?? []), item]);
    }
    return [...days];
  }, [data]);

  return (
    <>
      <div className="mt-4 flex min-h-11 flex-wrap items-center justify-between gap-x-4">
        <div className="-ml-3 flex items-center">
          <Button variant="text" size="icon" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="上個月">
            <ChevronLeft />
          </Button>
          <span className="min-w-[7.5rem] text-center text-[17px] font-semibold tabular-nums text-ink">
            {monthLabel(month)}
          </span>
          <Button
            variant="text"
            size="icon"
            onClick={() => setMonth(shiftMonth(month, 1))}
            disabled={month >= thisMonth}
            aria-label="下個月"
          >
            <ChevronRight />
          </Button>
        </div>
        {data && (
          <p className="text-[13px] text-ink-3">
            收到{" "}
            <b className="text-xl font-semibold tabular-nums text-ink">${formatMoney(data.total)}</b>
          </p>
        )}
      </div>

      {!data ? (
        isError ? (
          <p role="alert" className="py-6 text-[15px] text-ink-2">
            讀不到收款資料。
            <Button variant="link" onClick={refetch} className="underline">
              再試一次
            </Button>
          </p>
        ) : (
          <RowsSkeleton />
        )
      ) : data.items.length === 0 ? (
        <EmptyState kind="inline" className="mt-4" title="這個月還沒有確認收到的錢。" />
      ) : (
        <>
          <section aria-labelledby="payment-holders">
            <SectionHeading id="payment-holders" title="錢在誰手上" />
            <ul className="mt-1">
              {data.holders.map((holder) => (
                <li
                  key={holder.userId ?? "none"}
                  className="flex min-h-14 items-center justify-between gap-3 border-b border-line py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-medium text-ink">{holder.name ?? "沒記收款人"}</p>
                    <p className="text-[13px] text-ink-2">{holderNote(holder)}</p>
                  </div>
                  <span className="shrink-0 text-[15px] font-semibold tabular-nums text-ink">
                    ${formatMoney(holder.total)}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="payment-confirmed">
            <SectionHeading id="payment-confirmed" title="收到的每一筆" note={`${data.items.length} 筆`} />
            {byDay.map(([date, items]) => (
              <div key={date} className="mt-3">
                <h3 className="text-[13px] font-medium tabular-nums text-ink-3">{formatDayLabel(date)}</h3>
                <ul>
                  {items.map((item) => (
                    <li key={item.key} className="flex min-h-14 items-center gap-3 border-b border-line py-2">
                      <div className="min-w-0 flex-1">
                        <Link
                          href={studentDetailHref(item.student.id, "/payments")}
                          className="block truncate text-[15px] font-medium text-ink hover:underline"
                        >
                          {item.student.name}
                        </Link>
                        <p className="truncate text-[13px] text-ink-2">
                          {[
                            item.what,
                            item.paymentMethod && METHOD_LABEL[item.paymentMethod],
                            item.receiver && `${item.receiver.name} ${item.handedTo ? `代收，交給 ${item.handedTo.name}` : "收"}`,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                      <span className="shrink-0 text-[15px] font-semibold tabular-nums text-ink">
                        ${formatMoney(item.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        </>
      )}
    </>
  );
};
