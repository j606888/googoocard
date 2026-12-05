"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { studentDetailHref } from "@/lib/studentNav";
import { MAX_ATTENTION_ROWS } from "@/domains/attendance/rosterInsights";
import BuyCardDrawer from "../BuyCardDrawer";
import type { TodoItem } from "./studentsTab";

const ACTION_CLASS =
  "flex min-h-8 shrink-0 cursor-pointer items-center gap-0.5 text-sm font-semibold text-primary-700 hover:text-primary-900";

/**
 * 「要處理 N」：學生分頁上唯一要老師做決定的一塊，琥珀底、一行一件事、一個動作
 * （買卡／看學生）。用卡的人沒來不放這裡——名單依來的頻率分組就看得到。
 * 名字和原因寫成一句話、可以換行，不再把名字截成「J..」。
 */
const AttentionList = ({
  todos,
  onOpenStudent,
}: {
  todos: TodoItem[];
  /** 桌面：在側邊開學生，不跳頁。 */
  onOpenStudent?: (studentId: number) => void;
}) => {
  const pathname = usePathname();
  const [showAll, setShowAll] = useState(false);

  if (todos.length === 0) return null;

  const shown = showAll ? todos : todos.slice(0, MAX_ATTENTION_ROWS);
  const overflow = todos.length - shown.length;

  return (
    <section aria-label="要處理" className="flex flex-col gap-1.5 rounded-2xl bg-warning-50 px-3.5 py-3">
      <h3 className="m-0 text-[13px] font-semibold text-warning-900">要處理 {todos.length}</h3>
      <ul className="m-0 flex list-none flex-col p-0">
        {shown.map(({ item, text, action }) => {
          const { student } = item;
          return (
            <li key={student.id} className="flex items-center gap-2.5 py-0.5 text-sm text-ink">
              <span className="min-w-0 flex-1 break-words">
                <b className="font-semibold">{student.name}</b> {text}
              </span>
              {action === "buy" ? (
                <BuyCardDrawer
                  student={student}
                  trigger={(open) => (
                    <button type="button" onClick={open} className={ACTION_CLASS}>
                      買卡
                      <ChevronRight aria-hidden="true" className="size-4" />
                    </button>
                  )}
                />
              ) : onOpenStudent ? (
                <button type="button" onClick={() => onOpenStudent(student.id)} className={ACTION_CLASS}>
                  看學生
                  <ChevronRight aria-hidden="true" className="size-4" />
                </button>
              ) : (
                <Link href={studentDetailHref(student.id, pathname)} className={ACTION_CLASS}>
                  看學生
                  <ChevronRight aria-hidden="true" className="size-4" />
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      {overflow > 0 && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="cursor-pointer self-start text-[13px] text-warning-900 hover:underline"
        >
          還有 {overflow} 位
        </button>
      )}
    </section>
  );
};

export default AttentionList;
