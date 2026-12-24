import type { ReactNode } from "react";
import { Student } from "@/store/slices/students";
import RoundCheckbox from "@/components/RoundCheckbox";
import StudentAvatar from "@/components/StudentAvatar";
import PresenceDots from "@/components/PresenceDots";
import { Info, MessageSquareText } from "lucide-react";
import StatusTag, { type StatusTone } from "@/components/StatusTag";
import type { CardOption } from "@/service/attendancePreview";
import { cardOptionMeta, cardOptionTitle, type PayChoice } from "@/hooks/attendanceRows";
import type { DropInOption } from "@/lib/dropInOptions";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

/** 名單的排法：手機一欄；桌面兩欄（由左到右、再往下），一個畫面看得到二十幾個人。 */
export const ATTENDANCE_ROWS = "lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-6";

export type RowDisplayTag = { tone: StatusTone; label: string };

/** 「這堂用哪張卡？」——有兩張以上能用的列才有。 */
export type CardPicker = {
  options: CardOption[];
  /** 目前會扣的那張；choose 還沒選是 null。 */
  selectedId: number | null;
  open: boolean;
  /** 點第二行（「… · 點這裡換卡」）。 */
  onLineClick: () => void;
  onPick: (studentCardId: number) => void;
};

/** 勾了卻沒卡的人當場決定「怎麼付？」：賣卡（`buy`）、單堂、先記著。 */
export type PayPicker = {
  /** 這堂課的單堂方案；沒開放單堂是 []。 */
  dropInOptions: DropInOption[];
  choice: PayChoice | undefined;
  onChoose: (choice: PayChoice | undefined) => void;
  /** 「賣他一張卡」按鈕（BuyCardDrawer 的 trigger）。 */
  buy: ReactNode;
};

const payChipClass = (on: boolean) =>
  cn(
    "min-h-11 shrink-0 cursor-pointer rounded-xl px-3.5 text-sm font-semibold outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-primary-300",
    on ? "bg-primary-900 text-white" : "bg-white text-neutral-900 ring-1 ring-inset ring-neutral-300 hover:bg-neutral-50"
  );

/**
 * 點名名單的一列（2026-12 改版）：滿版、列與列之間一條細線，不用圓角外框。
 * 顏色（2026-12-23 使用者定案，跟 App 原生點名同一套）：綠色只留給打勾——勾了不整列變綠、
 * 沒卡不整列變色（靠標籤和紅字），沒勾的人名字和頭像變淡。
 *
 * 名字旁最多一個標籤（沒卡／資格不符／未付／最後 1 堂／N 張卡）；第二行是「會扣哪張卡」，
 * 前面加上來源（自助簽到、體驗報名、新學員…）。右邊是最近 4 堂的小圓點、勾選框。
 *
 * 整列是一顆蓋滿的勾選按鈕（`absolute inset-0`）；換卡那一行、買卡、選卡清單疊在它上面，
 * 才不會變成按鈕包按鈕。
 */
const StudentOption = ({
  student,
  isChecked,
  onClick,
  isFirstTime = false,
  isSelfCheckIn = false,
  studentNote,
  isTrial = false,
  isSelfBooked = false,
  bookingNote,
  tag,
  cardLine,
  presence,
  picker,
  pay,
}: {
  student: Student;
  isChecked: boolean;
  isFirstTime?: boolean;
  isSelfCheckIn?: boolean;
  /** 學生自助簽到時留的話。 */
  studentNote?: string;
  isTrial?: boolean;
  /** 自己在 LINE／App 按了「我會去」。 */
  isSelfBooked?: boolean;
  /** 預約時寫的備註（「先試第一堂」）。 */
  bookingNote?: string | null;
  tag?: RowDisplayTag;
  /** 「Hustle 8 堂」「Hustle 8 堂 · 點這裡換卡」 */
  cardLine?: string | null;
  /** 最近 4 堂有沒有來（舊→新）；名冊外的人沒有。 */
  presence?: boolean[];
  picker?: CardPicker;
  /** 勾了卻沒卡時才給：列下面展開「怎麼付？」。 */
  pay?: PayPicker;
  onClick: (student: Student) => void;
}) => {
  const needsCard = isChecked && tag?.tone === "warning" && !cardLine;
  const origins = [
    isSelfCheckIn && "自助簽到",
    student.lineSelfClaimed && "自助認領",
    isTrial && "體驗報名",
    isSelfBooked && !isSelfCheckIn && "說會來",
    student.isNewStudent && "新學員",
  ].filter(Boolean);
  // 沒卡不擋點名：當場選怎麼付，沒選就是「先記著」——送出後這個人會在下課結帳頁等著處理。
  const payLine =
    pay?.choice?.kind === "dropIn"
      ? `單堂${pay.choice.optionName ? ` ${pay.choice.optionName}` : ""} $${formatMoney(pay.choice.amount)} · 下課收`
      : pay?.choice?.kind === "later"
        ? "先記著，下課結帳再處理"
        : "怎麼付？";
  const line = needsCard ? payLine : [...origins, cardLine].filter(Boolean).join(" · ");
  const showTag = Boolean(tag);

  return (
    <div
      className={cn(
        "relative border-t border-neutral-100 bg-white transition-colors hover:bg-neutral-50"
      )}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={isChecked}
        aria-label={`${student.name} 出席${tag ? `（${tag.label}）` : ""}`}
        data-testid="attendance-row"
        className="absolute inset-0 cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-primary-300"
        onClick={() => onClick(student)}
      />
      <div className="pointer-events-none relative flex min-h-[60px] items-center gap-3 px-5 py-2.5">
        <StudentAvatar
          className={cn("size-10 shrink-0 rounded-full object-cover", !isChecked && "opacity-60")}
          width={40}
          height={40}
          src={student.avatarUrl}
          alt=""
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span
              className={cn(
                "max-w-full shrink-0 truncate text-[15px]",
                isChecked ? "font-semibold text-neutral-900" : "font-medium text-neutral-600"
              )}
            >
              {student.name}
            </span>
            {student.note && <span className="truncate text-sm text-neutral-500">({student.note})</span>}
            {showTag && tag && <StatusTag tone={tag.tone}>{tag.label}</StatusTag>}
          </div>
          {line &&
            (picker && !needsCard ? (
              <button
                type="button"
                aria-expanded={picker.open}
                className="pointer-events-auto relative -my-1 flex max-w-full cursor-pointer items-baseline gap-2 py-1 text-left text-[13px] text-neutral-600"
                onClick={picker.onLineClick}
              >
                <span className="min-w-0 truncate">{line}</span>
                <span className="shrink-0 font-semibold text-primary-900 underline-offset-2 hover:underline">
                  {picker.selectedId === null ? "選一張" : "換一張"}
                </span>
              </button>
            ) : (
              <p
                className={cn(
                  "truncate text-[13px]",
                  needsCard ? "font-semibold text-danger-700" : "text-neutral-600"
                )}
              >
                {line}
              </p>
            ))}
          {bookingNote && <p className="truncate text-xs text-neutral-500">預約備註：{bookingNote}</p>}
        </div>
        {presence && <PresenceDots presence={presence} />}
        <RoundCheckbox isChecked={isChecked} className="size-[26px] shrink-0" />
      </div>
      {(studentNote || isFirstTime) && (
        <div className="pointer-events-none relative -mt-1.5 flex flex-col gap-1 pb-2.5">
          {studentNote && <StudentNoteLine note={studentNote} />}
          {isFirstTime && (
            <div className="flex items-center gap-1 pl-[72px]">
              <Info className="size-3.5 text-primary-700" aria-hidden="true" />
              <span className="text-xs font-medium text-primary-700">第一次上這門課</span>
            </div>
          )}
        </div>
      )}
      {needsCard && pay && (
        <div className="relative flex flex-wrap gap-2 pr-5 pb-3 pl-[72px]">
          {pay.buy}
          {pay.dropInOptions.map((option) => {
            const on =
              pay.choice?.kind === "dropIn" && (pay.choice.optionName ?? "") === option.name;
            return (
              <button
                key={option.name}
                type="button"
                aria-pressed={on}
                className={payChipClass(on)}
                onClick={() =>
                  pay.onChoose(
                    on ? undefined : { kind: "dropIn", amount: option.price, optionName: option.name || null }
                  )
                }
              >
                {option.name ? `單堂 ${option.name}` : "單堂"} ${formatMoney(option.price)}
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={pay.choice?.kind === "later"}
            className={payChipClass(pay.choice?.kind === "later")}
            onClick={() => pay.onChoose(pay.choice?.kind === "later" ? undefined : { kind: "later" })}
          >
            先記著
          </button>
        </div>
      )}
      {picker?.open && isChecked && (
        <div
          role="radiogroup"
          aria-label={`${student.name} 這堂用哪張卡`}
          className="relative flex flex-col pr-5 pb-3 pl-[72px]"
        >
          <p className="pb-1 text-xs text-neutral-500">這堂用哪張卡？</p>
          {picker.options.map((option) => {
            const isOn = option.studentCardId === picker.selectedId;
            return (
              <button
                key={option.studentCardId}
                type="button"
                role="radio"
                aria-checked={isOn}
                onClick={() => picker.onPick(option.studentCardId)}
                className="flex min-h-12 cursor-pointer items-center gap-2.5 border-t border-neutral-200 py-2 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-primary-300"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-[18px] shrink-0 rounded-full",
                    isOn ? "border-[6px] border-primary-900" : "border-[1.5px] border-neutral-300"
                  )}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-neutral-900">{cardOptionTitle(option)}</span>
                  <span className="block truncate text-xs text-neutral-600">{cardOptionMeta(option)}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default StudentOption;

/** 學生自助簽到時留給老師的話（點名列、整期列共用）。 */
export function StudentNoteLine({ note }: { note: string }) {
  return (
    <div className="flex items-start gap-1 pl-[72px] pr-5">
      <MessageSquareText className="mt-0.5 size-3.5 shrink-0 text-primary-700" aria-hidden="true" />
      <span className="text-xs leading-snug text-neutral-700">「{note}」</span>
    </div>
  );
}
