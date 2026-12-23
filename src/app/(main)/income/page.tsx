"use client";

import Link from "next/link";
import { ChevronRight, Sheet } from "lucide-react";
import Navbar from "@/features/Navbar";
import IncomeCalendar from "@/features/income/IncomeCalendar";
import { useGetTodosQuery } from "@/store/slices/todos";
import { useLocations } from "@/hooks/useLocations";
import { useIsAdmin } from "@/hooks/useIsAdmin";

const IncomePage = () => {
  // 還沒收的錢（課卡＋單堂＋整期）跟收款頁、鈴鐺同一份；明細在 /payments。
  const { data: todos } = useGetTodosQuery("all", { refetchOnFocus: true });
  const { locations } = useLocations();
  const isAdmin = useIsAdmin();
  const books = isAdmin ? locations.filter((l) => l.hasBook) : [];
  const unpaid = [
    ...(todos?.unpaidCards ?? []).map((c) => c.finalPrice),
    ...(todos?.unpaidDropIns ?? []).map((d) => d.amount),
    ...(todos?.unpaidEnrollments ?? []).map((e) => e.price),
  ];

  return (
    <>
      <Navbar />
      <div className="flex w-full flex-col px-5 pt-3 pb-10 lg:max-w-[1480px] lg:px-12 lg:pt-9">
        {books.length > 0 && (
          <div className="mb-3 flex flex-wrap gap-2">
            {books.map((location) => (
              <Link
                key={location.id}
                href={`/income/book/${location.id}`}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-primary-50 px-3.5 text-[15px] font-medium text-primary-900 hover:bg-primary-100"
              >
                <Sheet aria-hidden="true" className="size-4.5" />
                {location.name}帳
                <ChevronRight aria-hidden="true" className="size-4 text-primary-700" />
              </Link>
            ))}
          </div>
        )}
        <IncomeCalendar unpaidCount={unpaid.length} unpaidTotal={unpaid.reduce((sum, n) => sum + n, 0)} />
      </div>
    </>
  );
};

export default IncomePage;
