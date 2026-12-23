"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, CreditCard, Copy, MoreHorizontal, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import EmptyState from "@/components/EmptyState";
import MenuItem from "@/components/MenuItem";
import StatusTag from "@/components/StatusTag";
import { AvatarImg } from "@/components/StudentAvatar";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { LineInviteStudent, Student, useGetLineInvitesQuery } from "@/store/slices/students";
import ConfirmPaymentDrawer from "../ConfirmPaymentDrawer";
import { BuyCardDialog } from "../StudentDetail/CardsSection/BuyCard";
import { useCopyLineInvite } from "../LineInvites/useCopyLineInvite";
import {
  CHASE_GROUPS,
  ChaseGroup,
  chaseReminderText,
  daysSinceLastAttend,
  lastAttendLabel,
  remainingSessions,
} from "./studentFilters";

/** 每組先列幾人，其餘收在「看全部 N 人」。 */
export const CHASE_PREVIEW = 3;

const GROUP_LABEL: Record<ChaseGroup, string> = {
  renewal: "沒卡了還在上課",
  lastOne: "快用完",
  idle: "有卡，一個月沒來",
};

/** 多久沒來。手機第二行要完整的句子（「3 天前來過」），桌面欄位表頭已經寫「上次來」，只留「3 天前」。 */
const lastSeen = (group: ChaseGroup, student: Student, sentence: boolean): string => {
  const days = daysSinceLastAttend(student);
  if (days === null) return "尚未上課";
  if (group === "idle") return `${days} 天沒來`;
  return sentence ? `${lastAttendLabel(days)}來過` : lastAttendLabel(days);
};

/** 桌面的欄位：跟「在上課」「全部」的表格同一種排法，名字和按鈕之間不留一大片空白。 */
const COLS = "lg:grid-cols-[minmax(200px,2.2fr)_80px_minmax(0,1fr)_minmax(0,1fr)_200px]";

/** 按下去短暫變成「已複製」。 */
const useCopiedFlash = () => {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const flash = () => {
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1800);
  };
  return [copied, flash] as const;
};

const ChaseRow = ({
  group,
  student,
  invite,
  selected,
  onSelect,
}: {
  group: ChaseGroup;
  student: Student;
  invite: LineInviteStudent | undefined;
  selected: boolean;
  onSelect?: (student: Student) => void;
}) => {
  const [selling, setSelling] = useState(false);
  const [paying, setPaying] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, flashCopied] = useCopiedFlash();
  const copyInvite = useCopyLineInvite();

  const bound = student.lineBound === true;
  // 列表只帶沒過期的卡；舊的未付款（卡已過期）要到學生頁處理。多張時先收最早那張。
  const payCard = student.studentCards.filter((card) => !card.isPaid).at(-1) ?? null;
  const unpaidAmount = student.unpaidAmount ?? 0;
  const unpaidLabel = `未付${unpaidAmount > 0 ? ` $${formatMoney(unpaidAmount)}` : ""}`;
  const remaining = remainingSessions(student);

  const copyAction = () => {
    if (bound) {
      navigator.clipboard.writeText(chaseReminderText(group, student)).then(
        () => {
          flashCopied();
          toast.success("提醒文字已複製，貼到 LINE 傳給學生");
        },
        () => toast.error("複製失敗，請再試一次")
      );
    } else if (invite) {
      copyInvite(invite, flashCopied);
    }
  };
  const copyDisabled = !bound && !invite?.inviteMessage;
  const copyLabel = copied ? "已複製" : bound ? "複製提醒" : "複製邀請";
  const CopyIcon = copied ? Check : Copy;

  const stretched =
    "flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer after:absolute after:inset-0 after:content-[''] after:rounded-xl focus-visible:outline-none focus-visible:after:ring-[3px] focus-visible:after:ring-primary-300 focus-visible:after:ring-inset";
  const body = (
    <>
      <AvatarImg src={student.avatarUrl} alt="" className="size-10 shrink-0 rounded-full object-cover" />
      <span className="flex min-w-0 flex-col">
        <span className="flex items-baseline gap-1.5">
          <span className="truncate text-[15px] font-medium text-ink">{student.name}</span>
          <span className="hidden shrink-0 text-[13px] tabular-nums text-ink-3 sm:inline">#{student.number}</span>
          {!bound && <StatusTag tone="neutral" className="self-center lg:hidden">未綁 LINE</StatusTag>}
          {payCard && (
            <span className="hidden shrink-0 text-[13px] font-semibold tabular-nums text-warning-800 lg:inline">
              {unpaidLabel}
            </span>
          )}
        </span>
        {/* 手機：第二行；桌面拆成後面三欄 */}
        <span className="flex min-w-0 items-center gap-2 text-sm text-ink-2 lg:hidden">
          <span className="truncate tabular-nums">
            剩 {remaining} 堂 · {lastSeen(group, student, true)}
          </span>
          {payCard && <span className="shrink-0 font-semibold tabular-nums text-warning-800">{unpaidLabel}</span>}
        </span>
      </span>
    </>
  );

  const sellButton = (
    <Button type="button" variant="secondary" size="sm" onClick={() => setSelling(true)}>
      賣卡
    </Button>
  );
  const copyButton = (
    <Button type="button" variant="tonal" size="sm" aria-label={copyLabel} disabled={copyDisabled} onClick={copyAction}>
      <CopyIcon className="size-4" aria-hidden="true" />
      {/* 手機只留圖示，名字才不會被擠掉 */}
      <span className="hidden sm:inline">{copyLabel}</span>
    </Button>
  );

  return (
    <li className="lg:border-b lg:border-line lg:last:border-b-0">
      <div
        className={cn(
          "relative -mx-3 flex min-h-16 items-center gap-2 rounded-xl px-3 py-2 transition-colors hover:bg-surface lg:grid lg:gap-3",
          COLS,
          selected && "bg-primary-50 hover:bg-primary-50"
        )}
      >
      {onSelect ? (
        <button
          type="button"
          onClick={() => onSelect(student)}
          aria-current={selected ? "true" : undefined}
          className={stretched}
        >
          {body}
        </button>
      ) : (
        <Link href={`/students/${student.id}`} className={stretched}>
          {body}
        </Link>
      )}

      <span
        className={cn(
          "hidden text-sm tabular-nums lg:block",
          remaining === 0 ? "font-semibold text-warning-800" : "text-ink"
        )}
      >
        {remaining} 堂
      </span>
      <span className="hidden truncate text-sm tabular-nums text-ink lg:block">{lastSeen(group, student, false)}</span>
      <span className="hidden lg:block">
        {bound ? (
          <span className="rounded bg-[#E6F8EE] px-1.5 py-px text-[11px] font-semibold leading-4 text-[#06A346]">
            LINE
          </span>
        ) : (
          <StatusTag tone="neutral">未綁</StatusTag>
        )}
      </span>

      {/* 動作蓋在整列可點的連結上面；一列最多兩個控制項，其餘收進 ⋯ */}
      <div className="relative z-10 flex shrink-0 items-center justify-end gap-1.5">
        {payCard ? (
          <>
            <Button type="button" variant="secondary" size="sm" onClick={() => setPaying(true)}>
              <Wallet className="size-4" aria-hidden="true" />
              收錢
            </Button>
            <Popover open={menuOpen} onOpenChange={setMenuOpen}>
              <PopoverTrigger asChild>
                <Button type="button" variant="ghost" size="iconSm" aria-label={`${student.name} 的更多動作`}>
                  <MoreHorizontal className="size-5" aria-hidden="true" />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-48 p-1.5">
                <MenuItem
                  icon={<CreditCard className="size-4 text-ink-3" />}
                  onClick={() => {
                    setMenuOpen(false);
                    setSelling(true);
                  }}
                >
                  賣卡
                </MenuItem>
                <MenuItem
                  icon={<Copy className="size-4 text-ink-3" />}
                  disabled={copyDisabled}
                  onClick={() => {
                    setMenuOpen(false);
                    copyAction();
                  }}
                >
                  {bound ? "複製提醒" : "複製邀請"}
                </MenuItem>
              </PopoverContent>
            </Popover>
          </>
        ) : (
          <>
            {sellButton}
            {copyButton}
          </>
        )}
      </div>
      </div>

      {selling && <BuyCardDialog student={student} open onClose={() => setSelling(false)} />}
      {payCard && paying && (
        <ConfirmPaymentDrawer
          target={{
            studentId: student.id,
            studentCardId: payCard.id,
            studentName: student.name,
            cardName: payCard.card.name,
            serialNumber: payCard.serialNumber,
            finalPrice: payCard.finalPrice,
          }}
          onClose={() => setPaying(false)}
        />
      )}
    </li>
  );
};

/**
 * 「要追的」分頁：三組，每組一個小標題＋人數，先列 `CHASE_PREVIEW` 人，其餘「看全部 N 人」。
 * 每列右邊直接給下一步（賣卡、收錢、複製提醒／邀請）。三組都沒人就是一句空狀態。
 * 展開狀態由外面持有，桌面 ↑↓ 換人的順序才跟畫面一致。
 */
const ChaseList = ({
  groups,
  expanded,
  onToggleGroup,
  selectedId = null,
  onSelect,
}: {
  groups: Record<ChaseGroup, Student[]>;
  expanded: ReadonlySet<ChaseGroup>;
  onToggleGroup: (group: ChaseGroup) => void;
  selectedId?: number | null;
  /** 有給就是桌面抽屜模式（按鈕）；沒給就是手機（連到學生頁）。 */
  onSelect?: (student: Student) => void;
}) => {
  const { data: invites } = useGetLineInvitesQuery();
  const inviteById = new Map((invites?.students ?? []).map((invite) => [invite.id, invite]));
  const total = CHASE_GROUPS.reduce((sum, group) => sum + groups[group].length, 0);

  if (total === 0) {
    return <EmptyState kind="page" pose="happy" title="沒有要追的人" />;
  }

  return (
    <div>
      {/* 表頭只有桌面有，跟 DataView 同一個樣子 */}
      <div
        aria-hidden="true"
        className={cn("mb-5 hidden gap-3 border-b border-line pb-2 text-[13px] text-ink-3 lg:grid", COLS)}
      >
        <span>學生</span>
        <span>剩餘</span>
        <span>上次來</span>
        <span>LINE</span>
        <span />
      </div>
      <div className="flex flex-col gap-7 lg:gap-9">
      {CHASE_GROUPS.filter((group) => groups[group].length > 0).map((group) => {
        const people = groups[group];
        const open = expanded.has(group);
        const shown = open ? people : people.slice(0, CHASE_PREVIEW);
        const headingId = `chase-${group}`;
        return (
          <section key={group} aria-labelledby={headingId}>
            <div className="mb-1 flex min-h-9 items-center gap-3">
              <h2 id={headingId} className="text-[17px] font-semibold text-ink">
                {GROUP_LABEL[group]}
              </h2>
              <span className="text-[13px] tabular-nums text-ink-3">{people.length} 位</span>
            </div>
            <ul>
              {shown.map((student) => (
                <ChaseRow
                  key={student.id}
                  group={group}
                  student={student}
                  invite={inviteById.get(student.id)}
                  selected={student.id === selectedId}
                  onSelect={onSelect}
                />
              ))}
            </ul>
            {people.length > CHASE_PREVIEW && (
              <Button
                type="button"
                variant="text"
                size="sm"
                aria-expanded={open}
                onClick={() => onToggleGroup(group)}
                className="mt-1"
              >
                {open ? "收起" : `看全部 ${people.length} 人`}
              </Button>
            )}
          </section>
        );
      })}
      </div>
    </div>
  );
};

export default ChaseList;
