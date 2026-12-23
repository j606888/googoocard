"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import PaymentsScreen from "@/features/payments/PaymentsScreen";

const Payments = () => {
  const tab = useSearchParams().get("tab");
  return <PaymentsScreen initialTab={tab === "confirmed" ? "confirmed" : "unpaid"} />;
};

// 收款：誰還沒付／已確認（src/features/payments）。
const PaymentsPage = () => (
  <Suspense>
    <Payments />
  </Suspense>
);

export default PaymentsPage;
