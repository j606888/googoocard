import Link from "next/link";
import { Check } from "lucide-react";
import StudentAvatar from "@/components/StudentAvatar";
import StatusTag from "@/components/StatusTag";
import type { AttendanceRecord } from "@/store/slices/lessons";

/**
 * 小幫手點完名看到的簡版：到了誰（自己簽到／你勾的／沒卡），剩下收錢、補卡的事交給老師。
 * 小幫手一樣看得到金額（權限沒有變），只是這頁不放——想看就按「看結帳」。
 */
const AssistantDone = ({
  records,
  teacherName,
  owing,
  noCard,
  editHref,
  fullHref,
  justSubmitted,
}: {
  records: AttendanceRecord[];
  /** 這門課的老師；沒有就寫「老師」。 */
  teacherName: string | null;
  /** 幾個人要付錢、幾個人沒卡。 */
  owing: number;
  noCard: number;
  editHref: string;
  fullHref: string;
  /** 剛點完名：不是自己簽到的就是「你勾的」；回頭看別人點的那堂就不這樣講。 */
  justSubmitted: boolean;
}) => {
  const rest = [owing > 0 && `${owing} 個人要付錢`, noCard > 0 && `${noCard} 個人沒卡`].filter(Boolean).join("、");
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col">
        {records.map((record) => {
          const resolved = Boolean(record.cardName || record.dropIn || record.enrollment);
          return (
            <li key={record.studentId} className="flex min-h-13 items-center gap-3 border-b border-line py-2">
              <StudentAvatar
                src={record.studentAvatarUrl}
                width={36}
                height={36}
                alt=""
                className="size-9 shrink-0 rounded-full object-cover"
              />
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="min-w-0 truncate text-[15px] font-semibold text-ink">{record.studentName}</span>
                  {!resolved && <StatusTag tone="warning">沒卡</StatusTag>}
                </div>
                <p className="truncate text-[13px] text-ink-2">{record.source === "STUDENT" ? "自己簽到" : justSubmitted ? "你勾的" : "點名時勾的"}</p>
              </div>
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary-900 text-white">
                <Check aria-hidden="true" className="size-4" strokeWidth={3.5} />
              </span>
            </li>
          );
        })}
      </ul>

      <div className="rounded-2xl bg-band p-4">
        <p className="text-[15px] font-semibold text-ink">
          {rest ? `剩下的交給 ${teacherName ?? "老師"}` : "點完名就沒事了"}
        </p>
        <p className="mt-1 text-sm leading-relaxed text-ink-2">
          {rest
            ? `${rest}，已經出現在老師的「待處理」，你不用收。`
            : "這堂沒有人要付錢、也沒有人沒卡。"}
        </p>
      </div>

      <div className="flex flex-wrap gap-6">
        <Link href={editHref} className="flex min-h-11 items-center text-[15px] font-semibold text-primary-900 hover:underline">
          修改這堂點名
        </Link>
        <Link href={fullHref} className="flex min-h-11 items-center text-[15px] font-semibold text-primary-900 hover:underline">
          看結帳
        </Link>
      </div>
    </div>
  );
};

export default AssistantDone;
