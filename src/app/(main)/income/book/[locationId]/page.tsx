"use client";

import { useParams } from "next/navigation";
import Navbar from "@/features/Navbar";
import LocationBook from "@/features/locationBook/LocationBook";

const LocationBookPage = () => {
  const { locationId } = useParams<{ locationId: string }>();
  return (
    <>
      <Navbar />
      <LocationBook locationId={Number(locationId)} />
    </>
  );
};

export default LocationBookPage;
