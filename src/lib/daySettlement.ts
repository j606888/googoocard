/**
 * 當日結算單（/income/settlement/[locationId]）的純函式與型別。
 * 一天一張：這天要付給誰多少、剩下留在帳主這邊的是什麼。付完「鎖住」就把數字存成快照，
 * 之後補點名、改分潤都不動它，差額列在下一張（`owedDiffs`）。資料由 src/service/daySettlement.ts 撈。
 */
export type MoneyKind = "card" | "dropIn" | "term";

export interface SlipLine {
  label: string;
  teacherId: number | null;
  amount: number;
  formula: string;
}

/** 這堂收入的一列：誰、怎麼付的、算進多少。整期沒來的也有一列（錢照算）。 */
export interface SlipStudent {
  studentId: number;
  name: string;
  /** 「4 堂課卡」「單堂 · 學生價」「整期 · 請假」。 */
  how: string;
  /** null = 還沒扣卡，所以沒算進收入。 */
  amount: number | null;
  unpaid: boolean;
}

/** 這天的一堂。沒設分潤 → lines／remainder 是 null；還沒點名 → taken = false、數字都是 0。 */
export interface SlipSession {
  periodId: number;
  lessonId: number;
  lessonName: string;
  time: string;
  taken: boolean;
  attendeeCount: number;
  income: number;
  byKind: Record<MoneyKind, number>;
  lines: SlipLine[] | null;
  remainder: { label: string; amount: number } | null;
  /** 收入是這些人加起來的。 */
  students: SlipStudent[];
  /** 有上課、錢還沒付的人：照樣算進收入，只是提醒。 */
  unpaid: string[];
}

export interface SlipPay {
  teacherId: number;
  name: string;
  amount: number;
  /** 帳主自己的教師費：算支出，但不用付給別人。 */
  isKeeper: boolean;
  parts: { lessonName: string; amount: number; formula: string }[];
}

/** 前面某天鎖住之後又變動的差額：補付是正的、多付是負的。 */
export interface SlipAdjustment {
  date: string;
  teacherId: number;
  name: string;
  amount: number;
}

export interface SlipTotals {
  income: number;
  pays: SlipPay[];
  /** 不用付給老師的：場地費、水庫，同名的加在一起。 */
  kept: { label: string; amount: number }[];
}

/** DaySettlement.snapshot 的形狀。 */
export interface SlipSnapshot extends SlipTotals {
  version: 1;
  keeperName: string;
  /** 鎖住那時的帳主是哪位老師：之後換人管錢，這張還是照當時的算。 */
  keeperTeacherId: number | null;
  sessions: SlipSession[];
  adjustments: SlipAdjustment[];
  /** 實際要付給別人的總額（含 adjustments）。 */
  payTotal: number;
}

const sum = (amounts: number[]) => amounts.reduce((total, n) => total + n, 0);

/** 一天的每一堂 → 每個人多少、留下多少。人名用名冊上的；規則裡抄的名字只在名冊找不到時用。 */
export function slipTotals(
  sessions: Pick<SlipSession, "lessonName" | "income" | "lines" | "remainder">[],
  teacherNames: Map<number, string>,
  keeperTeacherId: number | null
): SlipTotals {
  const pays = new Map<number, SlipPay>();
  const kept = new Map<string, number>();
  for (const session of sessions) {
    for (const line of session.lines ?? []) {
      if (line.teacherId === null) {
        kept.set(line.label, (kept.get(line.label) ?? 0) + line.amount);
        continue;
      }
      const pay = pays.get(line.teacherId) ?? {
        teacherId: line.teacherId,
        name: teacherNames.get(line.teacherId) ?? line.label,
        amount: 0,
        isKeeper: line.teacherId === keeperTeacherId,
        parts: [],
      };
      pay.amount += line.amount;
      pay.parts.push({ lessonName: session.lessonName, amount: line.amount, formula: line.formula });
      pays.set(line.teacherId, pay);
    }
    if (session.remainder) {
      const { label, amount } = session.remainder;
      kept.set(label, (kept.get(label) ?? 0) + amount);
    }
  }
  return {
    income: sum(sessions.map((s) => s.income)),
    pays: [...pays.values()].sort((a, b) => Number(a.isKeeper) - Number(b.isKeeper) || b.amount - a.amount),
    kept: [...kept.entries()].map(([label, amount]) => ({ label, amount })),
  };
}

export const payTotalOf = (pays: SlipPay[], adjustments: SlipAdjustment[]) =>
  sum(pays.filter((p) => !p.isKeeper).map((p) => p.amount)) + sum(adjustments.map((a) => a.amount));

/** 每個人這天實際要拿到多少：當天的加上前面的差額，一人一列。帳主自己的不在裡面。 */
export function payees(pays: SlipPay[], adjustments: SlipAdjustment[]) {
  const rows = new Map(
    pays.filter((p) => !p.isKeeper).map((p) => [p.teacherId, { ...p, adjustments: [] as SlipAdjustment[] }])
  );
  for (const adjustment of adjustments) {
    const row = rows.get(adjustment.teacherId) ?? {
      teacherId: adjustment.teacherId,
      name: adjustment.name,
      amount: 0,
      isKeeper: false,
      parts: [],
      adjustments: [],
    };
    row.amount += adjustment.amount;
    row.adjustments.push(adjustment);
    rows.set(adjustment.teacherId, row);
  }
  return [...rows.values()];
}

/**
 * 一張鎖住的單，現在重算跟當時付的差多少。`later` = 其他鎖住的單已經補過這天的差額。
 * 帳主自己的不算——錢本來就在他那裡。
 */
export function owedDiffs(date: string, now: SlipPay[], paid: SlipPay[], later: SlipAdjustment[]): SlipAdjustment[] {
  const diffs = new Map<number, SlipAdjustment>();
  const add = (teacherId: number, name: string, amount: number) => {
    const row = diffs.get(teacherId) ?? { date, teacherId, name, amount: 0 };
    row.amount += amount;
    diffs.set(teacherId, row);
  };
  for (const p of now) if (!p.isKeeper) add(p.teacherId, p.name, p.amount);
  for (const p of paid) if (!p.isKeeper) add(p.teacherId, p.name, -p.amount);
  for (const a of later) if (a.date === date) add(a.teacherId, a.name, -a.amount);
  return [...diffs.values()].filter((d) => d.amount !== 0);
}
