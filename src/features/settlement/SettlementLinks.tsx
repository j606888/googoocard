"use client";

import Link from "next/link";
import { ChevronRight, ReceiptText } from "lucide-react";
import { useGetSettlementRemindersQuery } from "@/store/slices/settlements";

const shortDate = (date: string) => date.slice(5).split("-").map(Number).join("/");
const hrefOf = (locationId: number, date?: string | null) =>
  `/income/settlement/${locationId}${date ? `?date=${date}` : ""}`;

/** 收入頁最上面：這個人看得到的每個分部的結算單。 */
export const SettlementChips = ({ className }: { className: string }) => {
  const { data } = useGetSettlementRemindersQuery();
  return (data ?? []).map((r) => (
    <Link key={r.locationId} href={hrefOf(r.locationId)} className={className}>
      <ReceiptText aria-hidden="true" className="size-4.5" />
      {r.locationName}結算單
      <ChevronRight aria-hidden="true" className="size-4 text-primary-700" />
    </Link>
  ));
};

/** 今天頁：管錢的人今天要結算、或前面還有沒鎖的。還沒開始用（沒鎖過）的分部不提醒。 */
export const useSettlementTodos = () => {
  const { data } = useGetSettlementRemindersQuery(undefined, { refetchOnMountOrArgChange: true, refetchOnFocus: true });
  return (data ?? [])
    .filter((r) => r.isKeeper && r.inUse)
    .flatMap((r) => {
      const dates = [...new Set([...r.overdue, ...(r.today ? [r.today] : [])])];
      if (dates.length === 0) return [];
      return [
        {
          key: r.locationId,
          href: hrefOf(r.locationId, dates[0]),
          count: dates.length,
          text: `張${r.locationName}結算單還沒鎖`,
          sub: dates.map(shortDate).join("、"),
        },
      ];
    });
};

/** 結帳頁：這堂那天的結算單還沒鎖，就給一個入口。 */
export const PeriodSettlementLink = ({ locationId, date }: { locationId: number | null | undefined; date: string }) => {
  const { data } = useGetSettlementRemindersQuery(undefined, { refetchOnMountOrArgChange: true });
  const row = data?.find((r) => r.locationId === locationId);
  if (!row || (row.today !== date && !row.overdue.includes(date))) return null;
  return (
    <Link
      href={hrefOf(row.locationId, date)}
      className="flex min-h-13 items-center gap-3 rounded-xl bg-primary-50 px-4 text-[15px] font-semibold text-primary-900 hover:bg-primary-100"
    >
      <ReceiptText aria-hidden="true" className="size-5" />
      <span className="flex-1">
        {row.locationName} {shortDate(date)} 結算單
      </span>
      <ChevronRight aria-hidden="true" className="size-4 text-primary-700" />
    </Link>
  );
};
