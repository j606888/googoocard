import type { SlipStudent } from "@/lib/daySettlement";
import { formatShare } from "@/lib/money";

/** 一堂的學生明細：誰、怎麼付、算多少，加起來就是這堂收入。畫面和截圖共用。 */
export default function SlipStudents({ students }: { students: SlipStudent[] }) {
  return (
    <ul>
      {students.map((s) => (
        <li key={s.studentId} className="flex min-h-7 items-baseline gap-2 text-sm">
          <span className="min-w-0 flex-1 truncate font-medium text-ink">{s.name}</span>
          <span className="flex max-w-[55%] shrink-0 items-baseline text-[13px] text-ink-3">
            <span className={s.amount === null ? "text-warning-800" : "truncate"}>{s.how}</span>
            {s.unpaid && <span className="shrink-0 text-warning-800">（未付）</span>}
          </span>
          <span className="w-14 shrink-0 text-right tabular-nums text-ink">{s.amount === null ? "—" : formatShare(s.amount)}</span>
        </li>
      ))}
    </ul>
  );
}
