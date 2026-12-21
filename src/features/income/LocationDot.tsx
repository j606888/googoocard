"use client";

import { useLocationTones } from "./useLocationTones";

/** 分部的顏色圓點，旁邊一定有分部名稱。 */
const LocationDot = ({ id }: { id: number | null | undefined }) => (
  <span aria-hidden="true" className="inline-block size-2 shrink-0 rounded-full" style={useLocationTones().dot(id)} />
);

export default LocationDot;
