"use client";

import { useParams, useSearchParams } from "next/navigation";
import Navbar from "@/features/Navbar";
import SettlementScreen from "@/features/settlement/SettlementScreen";

const SettlementPage = () => {
  const { locationId } = useParams<{ locationId: string }>();
  const date = useSearchParams().get("date") ?? undefined;
  return (
    <>
      <Navbar />
      <SettlementScreen locationId={Number(locationId)} date={date} />
    </>
  );
};

export default SettlementPage;
