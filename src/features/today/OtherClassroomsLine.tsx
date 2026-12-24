"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { isInApp } from "@/lib/inApp";
import { useSwitchClassroomMutation } from "@/store/slices/classrooms";
import { useGetOtherClassroomsTodayQuery, type OtherClassroomToday } from "@/store/slices/me";
import { markClassroomsUsed } from "../nav/classroomRecents";

const label = (row: OtherClassroomToday) =>
  `${row.classroomName} ${format(new Date(row.startTime), "HH:mm")} ${row.lessonName}${row.count > 1 ? ` 等 ${row.count} 堂` : ""}`;

/** 「其他教室今天：Hustle 19:30 Zouk」。點下去切過去；App 的切換在原生「更多」分頁，所以只寫不能點。 */
const OtherClassroomsLine = ({ currentId }: { currentId: number | undefined }) => {
  const router = useRouter();
  const { data } = useGetOtherClassroomsTodayQuery(undefined, { refetchOnMountOrArgChange: true });
  const [switchClassroom] = useSwitchClassroomMutation();
  const [inApp, setInApp] = useState(false);
  useEffect(() => setInApp(isInApp(navigator.userAgent)), []);
  if (!data || data.length === 0) return null;

  const go = async (id: number) => {
    markClassroomsUsed(currentId, id);
    await switchClassroom({ id: String(id) });
    router.push("/today");
  };

  return (
    <p className="mt-1 text-[13px] leading-5 text-ink-3 lg:text-sm">
      其他教室今天：
      {data.map((row, i) => (
        <span key={row.classroomId}>
          {i > 0 && "、"}
          {inApp ? (
            label(row)
          ) : (
            <button
              type="button"
              aria-label={`切換到 ${label(row)}`}
              onClick={() => go(row.classroomId)}
              className="relative cursor-pointer text-left font-medium text-primary-800 outline-none after:absolute after:-inset-y-3 after:inset-x-0 hover:underline focus-visible:ring-[3px] focus-visible:ring-primary-300"
            >
              {label(row)}
            </button>
          )}
        </span>
      ))}
    </p>
  );
};

export default OtherClassroomsLine;
