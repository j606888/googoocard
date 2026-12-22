"use client";

import { useEffect, useState } from "react";
import type { Classroom } from "@/store/slices/classrooms";
import { readLastUsed, splitClassrooms, type LastUsed } from "./classroomRecents";

const Option = ({ classroom, onPick }: { classroom: Classroom; onPick: (id: number) => void }) => (
  <button
    onClick={() => onPick(classroom.id)}
    className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-neutral-50"
  >
    <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-900 text-sm font-bold text-white">
      {classroom.name.slice(0, 1)}
    </div>
    <span className="min-w-0 truncate font-medium text-neutral-900">{classroom.name}</span>
  </button>
);

const LABEL = "px-2 pb-1 pt-1.5 text-xs font-medium text-neutral-500";

/** 切換教室選單裡「其他教室」那一段；側欄和手機頁首的選單共用。 */
const ClassroomOptions = ({
  classrooms,
  onPick,
}: {
  /** 目前這間以外的教室。 */
  classrooms: Classroom[];
  onPick: (id: number) => void;
}) => {
  // 掛上去之後才讀 localStorage，伺服器和第一次畫出來的才會一樣。
  const [lastUsed, setLastUsed] = useState<LastUsed>({});
  useEffect(() => setLastUsed(readLastUsed()), []);

  if (classrooms.length === 0) {
    return <p className="px-2 py-2 text-sm text-neutral-500">沒有其他教室</p>;
  }

  const { recent, rest } = splitClassrooms(classrooms, lastUsed);
  const divided = recent.length > 0 && rest.length > 0;
  return (
    <>
      <p className={LABEL}>{divided ? "最近用過" : "切換教室"}</p>
      {(divided ? recent : classrooms).map((classroom) => (
        <Option key={classroom.id} classroom={classroom} onPick={onPick} />
      ))}
      {divided && (
        <>
          <p className={`${LABEL} mt-1 border-t border-neutral-200 pt-2.5`}>其他教室</p>
          {rest.map((classroom) => (
            <Option key={classroom.id} classroom={classroom} onPick={onPick} />
          ))}
        </>
      )}
    </>
  );
};

export default ClassroomOptions;
