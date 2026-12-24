"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Lock } from "lucide-react";
import { toast } from "sonner";
import ConfirmDialog from "@/components/ConfirmDialog";
import EmptyState from "@/components/EmptyState";
import InfoTip from "@/components/InfoTip";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDayLabel } from "@/features/income/calendarUtils";
import { payees, type SlipAdjustment } from "@/lib/daySettlement";
import { moneyText, signedMoney } from "@/lib/money";
import { toTaipeiDateKey, toTaipeiTime } from "@/lib/taipei-date";
import {
  useGetDaySettlementQuery,
  useLockDaySettlementMutation,
  useUnlockDaySettlementMutation,
  type DaySettlement,
  type Slip,
} from "@/store/slices/settlements";
import HandoverSection from "./HandoverSection";
import SlipShot from "./SlipShot";
import SessionList from "./SessionList";

const shortDate = (date: string) => date.slice(5).split("-").map(Number).join("/");
const errorCode = (e: unknown) => (e as { data?: { code?: string } })?.data?.code;

/**
 * 當日結算單：一個分部、一天一張。上面一個數字是今天要付出去的總額，下面一人一列；
 * 付完按「付完了，鎖住」，數字就不會再動。代收的錢在下面另一區，跟薪水不互相抵。
 * 規則在 `src/service/daySettlement.ts`。
 */
export default function SettlementScreen({ locationId, date }: { locationId: number; date?: string }) {
  const router = useRouter();
  // 點名、收款常在別的頁面、別支手機上發生：打開和切回來都重抓。
  const { currentData: data, error, refetch } = useGetDaySettlementQuery(
    { locationId, date },
    { refetchOnMountOrArgChange: true, refetchOnFocus: true }
  );
  const goTo = (next: string) => router.replace(`/income/settlement/${locationId}?date=${next}`);
  const code = errorCode(error);

  return (
    <div className="flex w-full flex-col px-5 pb-12 pt-2 lg:max-w-[720px] lg:px-12 lg:pt-9">
      <Link
        href="/income"
        className="-ml-1.5 flex min-h-11 w-fit items-center gap-0.5 rounded-lg pr-2 text-[15px] text-ink-2 hover:text-ink"
      >
        <ChevronLeft aria-hidden="true" className="size-5" />
        收入
      </Link>
      <h1 className="flex items-center gap-1 text-[28px] font-semibold leading-9 text-ink lg:text-[26px]">
        {data ? `${data.location.name}結算單` : "結算單"}
        <InfoTip label="結算單說明">
          薪水全部由{data?.keeper.name ?? "管錢的人"}付，不跟代收的錢互抵。付完鎖住之後，補點名或改分潤都不會動到這張，差額會列在下一張。
        </InfoTip>
      </h1>

      {!data ? (
        error ? (
          <p role="alert" className="py-6 text-[15px] text-ink-2">
            {code === "NOT_MONEY_KEEPER" ? (
              "只有管理員和管錢的人看得到結算單。"
            ) : code === "BOOK_NOT_OPEN" ? (
              <>
                這個分部還沒設定錢歸誰管。
                <Link href={`/income/book/${locationId}`} className="font-semibold text-primary-800 hover:underline">
                  去設定
                </Link>
              </>
            ) : (
              <>
                讀不到結算單。
                <Button variant="link" onClick={refetch} className="underline">
                  再試一次
                </Button>
              </>
            )}
          </p>
        ) : (
          <SlipSkeleton />
        )
      ) : (
        <>
          <DayPager data={data} onPick={goTo} />
          <Overdue data={data} onPick={goTo} />
          {data.slip && data.date ? (
            <SlipBody key={data.date} locationId={locationId} date={data.date} slip={data.slip} locationName={data.location.name} onLocked={() => goTo(data.date!)} />
          ) : (
            <EmptyState
              kind="page"
              pose="side"
              className="mt-6"
              title={data.date ? "這天沒有要結算的課" : "還沒有結算單"}
              description={data.nextDate ? `第一張會是 ${formatDayLabel(data.nextDate)}。` : undefined}
            />
          )}
          <HandoverSection rows={data.handovers} keeper={data.keeper} />
        </>
      )}
    </div>
  );
}

/** ‹ 1月10日（日） › ：只在上課日之間移動。 */
const DayPager = ({ data, onPick }: { data: DaySettlement; onPick: (date: string) => void }) => {
  if (!data.date) return null;
  const { date } = data;
  const older = data.days.filter((d) => d.date < date).at(-1);
  const newer = data.days.find((d) => d.date > date);
  return (
    <div className="-ml-3 mt-2 flex items-center">
      <Button variant="text" size="icon" aria-label="前一個上課日" disabled={!older} onClick={() => older && onPick(older.date)}>
        <ChevronLeft />
      </Button>
      <span className="min-w-[7.5rem] text-center text-[17px] font-semibold tabular-nums text-ink">{formatDayLabel(date)}</span>
      <Button variant="text" size="icon" aria-label="後一個上課日" disabled={!newer} onClick={() => newer && onPick(newer.date)}>
        <ChevronRight />
      </Button>
      {date === toTaipeiDateKey(new Date()) && <span className="text-[13px] text-ink-3">今天</span>}
    </div>
  );
};

/** 前面還有幾天沒鎖（正在看的那天不算）。 */
const Overdue = ({ data, onPick }: { data: DaySettlement; onPick: (date: string) => void }) => {
  const others = data.overdue.filter((d) => d !== data.date);
  if (others.length === 0) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-1 text-[15px] text-warning-800">
      還沒鎖：
      {others.map((d) => (
        <button
          key={d}
          type="button"
          onClick={() => onPick(d)}
          className="min-h-11 cursor-pointer rounded-lg px-2 font-semibold tabular-nums hover:bg-neutral-100 lg:min-h-9"
        >
          {shortDate(d)}
        </button>
      ))}
    </p>
  );
};

const SlipBody = ({
  locationId,
  date,
  slip,
  locationName,
  onLocked,
}: {
  locationId: number;
  date: string;
  slip: Slip;
  locationName: string;
  /** 網址沒帶日期時開的是「最近一張還沒鎖的」：先把日期釘住，鎖完才不會跳到別天。 */
  onLocked: () => void;
}) => {
  const [asking, setAsking] = useState<"lock" | "unlock" | null>(null);
  const [shot, setShot] = useState(false);
  const [lock, { isLoading: isLocking }] = useLockDaySettlementMutation();
  const [unlock, { isLoading: isUnlocking }] = useUnlockDaySettlementMutation();
  const rows = payees(slip.pays, slip.adjustments);
  const own = slip.pays.find((p) => p.isKeeper);
  const untaken = slip.sessions.filter((s) => !s.taken).length;
  const unsplit = slip.sessions.filter((s) => s.taken && !s.lines).length;
  const uncharged = slip.sessions.flatMap((s) => s.students.filter((x) => x.amount === null).map((x) => ({ ...x, session: s })));
  const locked = slip.lockedAt !== null;

  const confirmLock = async () => {
    onLocked();
    try {
      const pays = rows.map(({ teacherId, amount }) => ({ teacherId, amount }));
      await lock({ locationId, date, payTotal: slip.payTotal, pays }).unwrap();
      toast.success(`${formatDayLabel(date)} 鎖住了`);
    } catch (e) {
      const reason = errorCode(e);
      toast.error(
        reason === "SLIP_CHANGED"
          ? "剛剛有人改了點名，金額變了。看過新的數字再鎖一次"
          : reason === "ALREADY_LOCKED"
            ? "已經有人鎖好了"
            : "沒有鎖成功，再試一次"
      );
    } finally {
      setAsking(null);
    }
  };
  const confirmUnlock = async () => {
    try {
      await unlock({ locationId, date }).unwrap();
      toast.success("解鎖了，數字會照現在的點名重算");
    } catch (e) {
      toast.error(errorCode(e) === "ADJUSTED_LATER" ? "後面的結算單已經補過這天的差額，要先解鎖那一張" : "沒有解鎖成功，再試一次");
    } finally {
      setAsking(null);
    }
  };

  return (
    <>
      <p className="mt-3">
        <span className="flex items-center gap-1.5 text-[13px] text-ink-3">
          {locked ? (
            <>
              <Lock aria-hidden="true" className="size-3.5" />
              付完了 · {slip.lockedBy} {shortDate(toTaipeiDateKey(new Date(slip.lockedAt!)))} {toTaipeiTime(new Date(slip.lockedAt!))} 鎖住
            </>
          ) : (
            "要付給老師的"
          )}
        </span>
        <span className="text-[40px] font-semibold leading-[48px] tabular-nums text-ink">{moneyText(slip.payTotal)}</span>
      </p>

      {rows.length === 0 ? (
        <p className="py-3 text-[15px] text-ink-2">{untaken > 0 ? "點完名才會有金額。" : "這天沒有要付給別人的錢。"}</p>
      ) : (
        <ul className="mt-2 divide-y divide-line border-y border-line">
          {rows.map((row) => (
            <li key={row.teacherId} className="py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate text-[17px] font-semibold text-ink">{row.name}</span>
                <span className="shrink-0 text-[20px] font-semibold tabular-nums text-ink">{moneyText(row.amount)}</span>
              </div>
              <ul className="text-[13px] leading-6 text-ink-3">
                {row.parts.map((part, i) => (
                  <li key={i} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0">
                      {part.lessonName} · {part.formula}
                    </span>
                    <span className="shrink-0 tabular-nums">{moneyText(part.amount)}</span>
                  </li>
                ))}
                {row.adjustments.map((a) => (
                  <li key={a.date} className="flex items-baseline justify-between gap-3 text-warning-800">
                    <span>{shortDate(a.date)} 結算後變動</span>
                    <span className="shrink-0 tabular-nums">{signedMoney(a.amount)}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}

      {(own || slip.kept.length > 0) && (
        <section aria-labelledby="slip-kept" className="mt-5">
          <h2 id="slip-kept" className="text-[13px] font-medium text-ink-3">
            留在{slip.keeperName}這邊
          </h2>
          <ul className="text-[15px] text-ink-2">
            {[...(own ? [{ label: `${own.name}的教師費`, amount: own.amount }] : []), ...slip.kept].map((k) => (
              <li key={k.label} className="flex min-h-9 items-center justify-between gap-3">
                <span className="min-w-0 truncate">{k.label}</span>
                <span className="tabular-nums">{moneyText(k.amount)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {locked && slip.changes.length > 0 && <Changes changes={slip.changes} />}
      {!locked && (untaken > 0 || unsplit > 0 || uncharged.length > 0) && (
        <div className="mt-4 rounded-xl bg-warning-100 px-3.5 py-3 text-[14px] leading-6 text-warning-950">
          {(untaken > 0 || unsplit > 0) && (
            <p>
              {[untaken > 0 && `${untaken} 堂還沒點名`, unsplit > 0 && `${unsplit} 堂還沒設分潤`].filter(Boolean).join("、")}
              ，還沒算進來。
            </p>
          )}
          {uncharged.length > 0 && <p>有來但還沒扣卡，還沒算進來：</p>}
          {uncharged.map((x) => (
            <Link
              key={`${x.session.periodId}-${x.studentId}`}
              href={`/lessons/${x.session.lessonId}/periods/${x.session.periodId}/check-success`}
              className="flex min-h-11 items-center justify-between gap-3 font-semibold hover:underline lg:min-h-9"
            >
              <span className="min-w-0 truncate">
                {x.name} <span className="font-normal">· {x.session.lessonName}</span>
              </span>
              <span className="shrink-0">去處理</span>
            </Link>
          ))}
        </div>
      )}

      <div className="mt-5 flex gap-2.5">
        {locked ? (
          <Button variant="secondary" size="lg" className="flex-1" onClick={() => setShot(true)}>
            截圖用
          </Button>
        ) : (
          <>
            <Button
              size="lg"
              className="flex-1"
              disabled={slip.sessions.every((s) => !s.taken)}
              onClick={() => setAsking("lock")}
            >
              付完了，鎖住
            </Button>
            <Button variant="secondary" size="lg" onClick={() => setShot(true)}>
              截圖用
            </Button>
          </>
        )}
      </div>

      <SessionList sessions={slip.sessions} income={slip.income} />

      {locked && (
        <Button variant="ghost" size="sm" className="mt-3 h-11 self-start px-2 text-ink-3" onClick={() => setAsking("unlock")}>
          解鎖重算
        </Button>
      )}

      {shot && <SlipShot date={date} locationName={locationName} rows={rows} sessions={slip.sessions} total={slip.payTotal} onClose={() => setShot(false)} />}
      <ConfirmDialog
        open={asking === "lock"}
        title={`付完 ${moneyText(slip.payTotal)} 了嗎？`}
        message={
          untaken > 0 || uncharged.length > 0
            ? `還有 ${[untaken > 0 && `${untaken} 堂沒點名`, uncharged.length > 0 && `${uncharged.length} 人沒扣卡`].filter(Boolean).join("、")}，現在鎖住就不會算進這張，之後會列在下一張。`
            : "鎖住後這張的數字不會再變，之後有變動會列在下一張。"
        }
        confirmLabel="鎖住"
        isLoading={isLocking}
        onConfirm={confirmLock}
        onCancel={() => setAsking(null)}
      />
      <ConfirmDialog
        open={asking === "unlock"}
        title="解鎖這張結算單？"
        message="會照現在的點名和分潤重算，付過的紀錄也會拿掉。"
        confirmLabel="解鎖"
        variant="danger"
        isLoading={isUnlocking}
        onConfirm={confirmUnlock}
        onCancel={() => setAsking(null)}
      />
    </>
  );
};

const Changes = ({ changes }: { changes: SlipAdjustment[] }) => (
  <p className="mt-4 rounded-xl bg-warning-100 px-3.5 py-3 text-[14px] leading-6 text-warning-950">
    鎖住後有變動：{changes.map((c) => `${c.name} ${signedMoney(c.amount)}`).join("、")}。會列在下一張。
  </p>
);

const SlipSkeleton = () => (
  <div aria-busy="true" className="mt-4">
    <Skeleton className="h-6 w-36" />
    <Skeleton className="mt-5 h-11 w-32" />
    {[0, 1, 2].map((i) => (
      <Skeleton key={i} className="mt-4 h-10 w-full" />
    ))}
  </div>
);
