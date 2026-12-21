import { cn } from "@/lib/utils";

/** 分部帳的試算表格子：全部有細線、表頭黏在上面、數字靠右。只給 /income/book 用。 */
export const Sheet = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <table aria-label={label} className="w-full border-separate border-spacing-0 text-[14px] text-ink lg:text-[15px]">
    {children}
  </table>
);

const cell = "border-b border-r border-line px-2.5 py-2 last:border-r-0 lg:px-3";

export const Th = ({ num, className, children }: { num?: boolean; className?: string; children?: React.ReactNode }) => (
  <th
    scope="col"
    className={cn(
      cell,
      "sticky top-0 z-[1] whitespace-nowrap bg-primary-100 font-semibold text-primary-900",
      num ? "text-right" : "text-left",
      className
    )}
  >
    {children}
  </th>
);

export const Td = ({
  num,
  className,
  colSpan,
  children,
}: {
  num?: boolean;
  className?: string;
  colSpan?: number;
  children?: React.ReactNode;
}) => (
  <td colSpan={colSpan} className={cn(cell, num && "whitespace-nowrap text-right tabular-nums", className)}>
    {children}
  </td>
);

/** 最左邊的列號，只有電腦版有。 */
export const RowNo = ({ children }: { children?: React.ReactNode }) => (
  <td aria-hidden="true" className={cn(cell, "hidden w-11 bg-surface px-1 text-center text-[13px] text-ink-3 lg:table-cell lg:px-1")}>
    {children}
  </td>
);
export const RowNoHead = () => (
  <td aria-hidden="true" className={cn(cell, "sticky top-0 z-[1] hidden w-11 bg-primary-100 lg:table-cell")} />
);

/** 手機上擠在同一格的第二行。 */
export const Sub = ({ children }: { children: React.ReactNode }) => (
  <span className="block text-[13px] leading-snug text-ink-3 lg:hidden">{children}</span>
);

export const Unset = () => (
  <span className="rounded bg-warning-100 px-1.5 py-0.5 text-[13px] text-warning-950">未設定</span>
);

/** 只有電腦版才有的欄。 */
export const WIDE = "hidden lg:table-cell";
export const TOTAL_ROW = "bg-primary-50 font-semibold";
