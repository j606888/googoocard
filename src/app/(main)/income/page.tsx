"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, Sheet } from "lucide-react";
import Navbar from "@/features/Navbar";
import Drawer from "@/components/Drawer";
import IncomeCalendar from "@/features/income/IncomeCalendar";
import UnpaidTab from "@/features/income/UnpaidTab";
import { useGetUnpaidStudentCardsQuery } from "@/store/slices/students";
import { useLocations } from "@/hooks/useLocations";
import { useIsAdmin } from "@/hooks/useIsAdmin";

const IncomePage = () => {
  const [unpaidOpen, setUnpaidOpen] = useState(false);
  const { data: unpaidCards, isLoading: unpaidLoading } = useGetUnpaidStudentCardsQuery();
  const { locations } = useLocations();
  const isAdmin = useIsAdmin();
  const books = isAdmin ? locations.filter((l) => l.hasBook) : [];
  const unpaidCount = unpaidCards?.length ?? 0;
  const unpaidTotal = unpaidCards?.reduce((sum, card) => sum + card.finalPrice, 0) ?? 0;

  return (
    <>
      <Navbar />
      <div className="flex w-full flex-col px-5 pt-3 pb-10 lg:max-w-[1180px] lg:px-12 lg:pt-9">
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
        <IncomeCalendar
          unpaidCount={unpaidCount}
          unpaidTotal={unpaidTotal}
          unpaidLoading={unpaidLoading}
          onOpenUnpaid={() => setUnpaidOpen(true)}
        />
      </div>

      <Drawer
        open={unpaidOpen}
        onClose={() => setUnpaidOpen(false)}
        onSubmit={() => setUnpaidOpen(false)}
        title="未付款課卡"
        submitText="關閉"
      >
        <UnpaidTab />
      </Drawer>
    </>
  );
};

export default IncomePage;
