"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import InfoTip from "@/components/InfoTip";
import { formatMoney } from "@/lib/money";
import { useReceiveMoneyMutation, useUndoReceiveMoneyMutation, type HandoverIds } from "@/store/slices/income";
import type { SlipHandover } from "@/store/slices/settlements";

const shortDate = (date: string) => date.slice(5).split("-").map(Number).join("/");
const total = (rows: SlipHandover[]) => rows.reduce((sum, r) => sum + r.amount, 0);
const idsOf = (rows: SlipHandover[]): HandoverIds => {
  const of = (kind: SlipHandover["kind"]) => rows.filter((r) => r.kind === kind).map((r) => r.id);
  return { studentCardIds: of("card"), dropInIds: of("dropIn"), enrollmentIds: of("enrollment") };
};

/**
 * 代收的錢：別人幫忙收、要整筆交給管錢的人（不抵薪水）。一個代收的人一組，錢交過來就按「收到了」。
 * 另一個分部的帳主收的課卡另外一組——平常算他的，要算這邊的才按。
 */
export default function HandoverSection({
  rows,
  keeper,
}: {
  rows: SlipHandover[];
  keeper: { userId: number; name: string };
}) {
  const [showReceived, setShowReceived] = useState(false);
  const pending = rows.filter((r) => !r.receivedOn && !r.otherKeeper);
  const elsewhere = rows.filter((r) => !r.receivedOn && r.otherKeeper);
  const received = rows.filter((r) => r.receivedOn);
  if (rows.length === 0) return null;

  const collectors = [...new Set(pending.map((r) => r.collector))].map((name) => ({
    name: name ?? "沒記收款人",
    rows: pending.filter((r) => r.collector === name),
  }));

  return (
    <section aria-labelledby="slip-handover" className="mt-9 border-t border-line pt-6">
      <h2 id="slip-handover" className="flex items-center text-[17px] font-semibold text-ink">
        要交給{keeper.name}的錢
        <InfoTip label="代收說明">別人幫忙收的課卡、單堂、整期。整筆交過來，不從薪水裡扣。這裡列的是還沒交的全部，不只這一天。</InfoTip>
      </h2>
      {pending.length === 0 && <p className="py-2 text-[15px] text-ink-2">都交過來了。</p>}
      {collectors.map((group) => (
        <Group key={group.name} title={group.name} rows={group.rows} keeper={keeper} />
      ))}
      {elsewhere.length > 0 && (
        <Group title="別的分部收的卡，在這裡用" rows={elsewhere} keeper={keeper} fromOtherKeeper showCollector />
      )}
      {received.length > 0 && (
        <div className="mt-3">
          <button
            type="button"
            aria-expanded={showReceived}
            onClick={() => setShowReceived(!showReceived)}
            className="min-h-11 cursor-pointer text-[13px] font-medium text-ink-3 hover:text-ink"
          >
            最近收到的 {received.length} 筆，共 ${formatMoney(total(received))}
          </button>
          {showReceived && (
            <ul>
              {received.map((r) => (
                <Row key={`${r.kind}-${r.id}`} row={r} showCollector action={<UndoButton row={r} />} />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

const Group = ({
  title,
  rows,
  keeper,
  fromOtherKeeper = false,
  showCollector = false,
}: {
  title: string;
  rows: SlipHandover[];
  keeper: { userId: number; name: string };
  fromOtherKeeper?: boolean;
  showCollector?: boolean;
}) => {
  const [receive, { isLoading }] = useReceiveMoneyMutation();
  const submit = async (list: SlipHandover[]) => {
    try {
      await receive({ ...idsOf(list), toUserId: keeper.userId, fromOtherKeeper }).unwrap();
      toast.success(`${keeper.name} 收到 $${formatMoney(total(list))}`);
    } catch {
      toast.error("沒有記到，畫面更新後再試一次");
    }
  };
  const label = fromOtherKeeper ? "算這裡的" : "收到了";
  return (
    <div className="mt-3">
      <div className="flex min-h-11 items-center gap-3">
        <h3 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink">
          {title} <span className="tabular-nums">${formatMoney(total(rows))}</span>
        </h3>
        {!fromOtherKeeper && rows.length > 1 && (
          <Button variant="secondary" size="sm" className="h-11 lg:h-9" isLoading={isLoading} onClick={() => submit(rows)}>
            全部收到了
          </Button>
        )}
      </div>
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <Row
            key={`${r.kind}-${r.id}`}
            row={r}
            showCollector={showCollector}
            action={
              <Button variant="secondary" size="sm" className="h-11 lg:h-9" disabled={isLoading} onClick={() => submit([r])}>
                {label}
              </Button>
            }
          />
        ))}
      </ul>
    </div>
  );
};

const Row = ({ row, action, showCollector }: { row: SlipHandover; action: React.ReactNode; showCollector?: boolean }) => (
  <li className="flex min-h-14 items-center gap-3 py-2">
    <span className="min-w-0 flex-1">
      <span className="block truncate text-[15px] text-ink">{row.studentName}</span>
      <span className="block truncate text-[13px] text-ink-3">
        {shortDate(row.date)} · {row.what}
        {showCollector && row.collector && ` · ${row.collector} 收`}
      </span>
    </span>
    <span className="shrink-0 text-[15px] font-semibold tabular-nums text-ink">${formatMoney(row.amount)}</span>
    {action}
  </li>
);

const UndoButton = ({ row }: { row: SlipHandover }) => {
  const [undo, { isLoading }] = useUndoReceiveMoneyMutation();
  return (
    <Button
      variant="ghost"
      size="sm"
      className="h-11 px-2 text-[13px] text-ink-3 lg:h-9"
      isLoading={isLoading}
      onClick={() =>
        undo(idsOf([row]))
          .unwrap()
          .catch(() => toast.error("沒有改到，再試一次"))
      }
    >
      其實還沒收到
    </Button>
  );
};
