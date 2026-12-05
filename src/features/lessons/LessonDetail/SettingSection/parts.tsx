"use client";

import { ChevronRight } from "lucide-react";
import { GROUP_CARD } from "@/features/lessons/newLesson/grouped";
import { cn } from "@/lib/utils";

/**
 * 課程「設定」分頁的積木（Apple 設定頁風，跟新增課程精靈同一套 `grouped.tsx` 的白色群組）：
 * 淡灰綠底上的白色圓角群組、群組上方小標、下方灰色註解。
 */

export const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary-300";

/** 群組：小標＋白色圓角卡＋（錯誤）＋註解。 */
export const SettingsGroup = ({
  title,
  footer,
  errors = [],
  className,
  children,
}: {
  title?: string;
  footer?: React.ReactNode;
  errors?: (string | undefined)[];
  className?: string;
  children: React.ReactNode;
}) => {
  const shown = errors.filter((e): e is string => Boolean(e));
  return (
    <section className={cn("flex flex-col gap-1.5", className)}>
      {title && <h3 className="px-1 text-[13px] font-semibold text-ink-2">{title}</h3>}
      <div className={cn(GROUP_CARD, shown.length > 0 && "ring-1 ring-danger-500")}>{children}</div>
      {shown.map((error) => (
        <p key={error} role="alert" className="px-1 text-[13px] font-medium text-danger-700">
          {error}
        </p>
      ))}
      {footer && <p className="px-1 text-xs leading-relaxed text-ink-3">{footer}</p>}
    </section>
  );
};

/**
 * 一列「名稱 … 目前的值 ›」，點了在這一列下面攤開選項（一次一列，由呼叫端管）。
 */
export const PickRow = ({
  label,
  hint,
  value,
  open,
  onOpenChange,
  children,
}: {
  label: string;
  /** 名稱旁的小字（「決定誰能用複習卡」）。 */
  hint?: string;
  value: React.ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children?: React.ReactNode;
}) => (
  <div>
    <button
      type="button"
      aria-expanded={open}
      onClick={() => onOpenChange(!open)}
      className={cn(
        "flex min-h-12 w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left hover:bg-neutral-50 active:bg-neutral-100",
        FOCUS_RING
      )}
    >
      <span className="flex shrink-0 flex-col">
        <span className="text-[15px] text-ink">{label}</span>
        {hint && <span className="text-xs text-ink-3">{hint}</span>}
      </span>
      <span className="flex min-w-0 flex-1 items-center justify-end gap-1.5 text-right text-[15px] text-ink-2">
        {value}
      </span>
      <ChevronRight
        aria-hidden="true"
        className={cn("size-4 shrink-0 text-ink-3 transition-transform", open && "rotate-90")}
      />
    </button>
    {open && children && <div className="divide-y divide-[#eef2f0] border-t border-[#e4ebe7] bg-[#fafcfb]">{children}</div>}
  </div>
);

/** 列尾的文字小按鈕（「選卡 ›」「完成」）。 */
export const LinkButton = ({
  children,
  onClick,
  expanded,
  className,
}: {
  children: React.ReactNode;
  onClick: () => void;
  expanded?: boolean;
  className?: string;
}) => (
  <button
    type="button"
    aria-expanded={expanded}
    onClick={onClick}
    className={cn(
      "-mr-2 flex min-h-10 shrink-0 cursor-pointer items-center gap-0.5 rounded-lg px-2 text-sm font-semibold text-primary-800 hover:bg-primary-50",
      FOCUS_RING,
      className
    )}
  >
    {children}
  </button>
);
