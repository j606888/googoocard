import {
  BRAND,
  BRAND_DARK,
  BRAND_SUBTLE,
  ROW_DIVIDER,
  TEXT_MAIN,
  TEXT_MUTED,
  WARNING,
  type LineMessage,
} from "@/lib/line";
import { formatMoney } from "@/lib/money";
import { toTaipeiDateKey } from "@/lib/taipei-date";
import type { ScheduleEventKind } from "@/lib/scheduleEvents";

/**
 * 聊天室裡直接回的卡片（課表／價目表／我的課卡）。Pure builders over plain data —
 * the queries live in src/service/lineBot.ts — so the shapes are unit-tested
 * without a DB. Flex spec: https://developers.line.biz/en/reference/messaging-api/#flex-message
 */

/** Rows per day bubble before it says「還有 N 堂」— keeps the carousel well under LINE's size limit. */
export const MAX_ROWS_PER_DAY = 8;
/** LINE caps a carousel at 12 bubbles. */
const MAX_BUBBLES = 12;

const WEEKDAY = ["日", "一", "二", "三", "四", "五", "六"];
const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;

const taipeiParts = (d: Date) => {
  const t = new Date(d.getTime() + TAIPEI_OFFSET_MS);
  return {
    month: t.getUTCMonth() + 1,
    day: t.getUTCDate(),
    weekday: t.getUTCDay(),
    hhmm: `${String(t.getUTCHours()).padStart(2, "0")}:${String(t.getUTCMinutes()).padStart(2, "0")}`,
  };
};

/** 「10/27（二）」 */
export const taipeiDayLabel = (d: Date) => {
  const p = taipeiParts(d);
  return `${p.month}/${p.day}（${WEEKDAY[p.weekday]}）`;
};

// ── 課表 ────────────────────────────────────────────────────────────────────

export type SchedulePeriod = {
  startTime: Date;
  endTime: Date;
  lessonName: string;
  /** 「Bachata · 中階」 */
  styleLabel: string;
  teacherNames: string[];
  locationName: string | null;
};

/** A 課表事件 on one day (體驗課／練習／Party／停課…), already titled. */
export type ScheduleDayEvent = {
  kind: ScheduleEventKind;
  title: string;
  /** "HH:mm"; null = all day. */
  startTime: string | null;
  timeLabel: string | null;
  note: string | null;
};

export type ScheduleDay = { dateKey: string; label: string; periods: SchedulePeriod[]; events?: ScheduleDayEvent[] };

const dayLabelOfKey = (dateKey: string) => taipeiDayLabel(new Date(`${dateKey}T04:00:00Z`));

/**
 * Periods grouped by Taipei calendar day, in time order. `events` (by date key)
 * join their days — a day with only a 停課 or a Party still gets a bubble.
 */
export function groupByTaipeiDay(
  periods: SchedulePeriod[],
  events: Map<string, ScheduleDayEvent[]> = new Map()
): ScheduleDay[] {
  const days = new Map<string, ScheduleDay>();
  for (const p of [...periods].sort((a, b) => a.startTime.getTime() - b.startTime.getTime())) {
    const dateKey = toTaipeiDateKey(p.startTime);
    if (!days.has(dateKey)) days.set(dateKey, { dateKey, label: taipeiDayLabel(p.startTime), periods: [] });
    days.get(dateKey)!.periods.push(p);
  }
  for (const [dateKey, dayEvents] of events) {
    if (!dayEvents.length) continue;
    const day = days.get(dateKey) ?? { dateKey, label: dayLabelOfKey(dateKey), periods: [] };
    day.events = dayEvents;
    days.set(dateKey, day);
  }
  return [...days.values()].sort((a, b) => a.dateKey.localeCompare(b.dateKey));
}

const header = (title: string, subtitle: string): LineMessage => ({
  type: "box",
  layout: "vertical",
  backgroundColor: BRAND,
  paddingAll: "lg",
  spacing: "xs",
  contents: [
    { type: "text", text: title, weight: "bold", size: "lg", color: "#ffffff", wrap: true },
    { type: "text", text: subtitle, size: "xs", color: BRAND_SUBTLE, wrap: true },
  ],
});

const uriButton = (label: string, uri: string, primary = false): LineMessage => ({
  type: "button",
  style: primary ? "primary" : "secondary",
  color: primary ? BRAND : undefined,
  height: "sm",
  action: { type: "uri", label, uri },
});

const footer = (buttons: LineMessage[]): LineMessage | undefined =>
  buttons.length
    ? { type: "box", layout: "vertical", spacing: "sm", paddingAll: "md", contents: buttons }
    : undefined;

function periodRow(p: SchedulePeriod, showLocation: boolean): LineMessage {
  const meta = [p.styleLabel, p.teacherNames.join("、"), showLocation ? p.locationName : null]
    .filter(Boolean)
    .join(" · ");
  return {
    type: "box",
    layout: "horizontal",
    spacing: "md",
    paddingTop: "md",
    paddingBottom: "md",
    contents: [
      {
        type: "text",
        text: taipeiParts(p.startTime).hhmm,
        flex: 0,
        size: "sm",
        weight: "bold",
        color: BRAND_DARK,
      },
      {
        type: "box",
        layout: "vertical",
        flex: 1,
        contents: [
          { type: "text", text: p.lessonName, size: "sm", weight: "bold", color: TEXT_MAIN, wrap: true },
          ...(meta ? [{ type: "text", text: meta, size: "xs", color: TEXT_MUTED, wrap: true }] : []),
        ],
      },
    ],
  };
}

function eventRow(e: ScheduleDayEvent): LineMessage {
  const closed = e.kind === "closed";
  // The left column already shows the start; the sub-line adds the end (「19:30–20:30」) and the note.
  const meta = [e.timeLabel !== e.startTime ? e.timeLabel : null, e.note].filter(Boolean).join(" · ");
  return {
    type: "box",
    layout: "horizontal",
    spacing: "md",
    paddingTop: "md",
    paddingBottom: "md",
    contents: [
      {
        type: "text",
        text: e.startTime ?? "全天",
        flex: 0,
        size: "sm",
        weight: "bold",
        color: closed ? WARNING : BRAND_DARK,
      },
      {
        type: "box",
        layout: "vertical",
        flex: 1,
        contents: [
          { type: "text", text: e.title, size: "sm", weight: "bold", color: closed ? WARNING : TEXT_MAIN, wrap: true },
          ...(meta ? [{ type: "text", text: meta, size: "xs", color: TEXT_MUTED, wrap: true }] : []),
        ],
      },
    ],
  };
}

type DayRow = { sortKey: string; isPeriod: boolean; render: () => LineMessage };

/** Periods and events in one time-ordered list; all-day events (停課 first) on top. */
function dayRows(day: ScheduleDay, showLocation: boolean): DayRow[] {
  const rows: DayRow[] = [
    ...day.periods.map((p) => ({ sortKey: `1${taipeiParts(p.startTime).hhmm}`, isPeriod: true, render: () => periodRow(p, showLocation) })),
    ...(day.events ?? []).map((e) => ({
      sortKey: e.startTime ? `1${e.startTime}` : e.kind === "closed" ? "0a" : "0b",
      isPeriod: false,
      render: () => eventRow(e),
    })),
  ];
  return rows.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
}

/**
 * 未來一週課表：一天一張卡（carousel），課程時段和課表事件依時間排在一起。`locationName` = filtered to one 分部 (rows
 * then omit it); null = every location, each row names its own.
 */
export function scheduleCarousel(opts: {
  classroomName: string;
  locationName: string | null;
  days: ScheduleDay[];
  /** Google Maps link for the filtered location, when it has an address. */
  mapUri?: string | null;
}): LineMessage {
  const title = opts.locationName ? `${opts.locationName} 課表` : "課表";
  if (opts.days.length === 0) {
    return { type: "text", text: `${opts.classroomName}${opts.locationName ? `（${opts.locationName}）` : ""}未來一週沒有排課。` };
  }
  const bubbles = opts.days.slice(0, MAX_BUBBLES).map((day) => {
    const all = dayRows(day, !opts.locationName);
    const shown = all.slice(0, MAX_ROWS_PER_DAY);
    const rows: LineMessage[] = [];
    shown.forEach((row, i) => {
      if (i > 0) rows.push({ type: "separator", color: ROW_DIVIDER });
      rows.push(row.render());
    });
    const hidden = all.slice(MAX_ROWS_PER_DAY);
    if (hidden.length > 0) {
      const unit = hidden.every((r) => r.isPeriod) ? "堂" : "項";
      rows.push({ type: "text", text: `還有 ${hidden.length} ${unit}`, size: "xs", color: TEXT_MUTED, margin: "md" });
    }
    const actions = footer(opts.mapUri ? [uriButton("地圖", opts.mapUri)] : []);
    return {
      type: "bubble",
      size: "kilo",
      header: header(day.label, `${opts.classroomName} · ${title}`),
      body: { type: "box", layout: "vertical", paddingAll: "lg", paddingTop: "sm", contents: rows },
      ...(actions ? { footer: actions } : {}),
    };
  });
  return {
    type: "flex",
    altText: `${opts.classroomName} ${title}（未來一週）`,
    contents: { type: "carousel", contents: bubbles },
  };
}

/** Google Maps search link for an address (opens the Maps app on phones). */
export const mapsUri = (query: string) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;

// ── 教室地點 ────────────────────────────────────────────────────────────────

export type ClassroomLocation = { name: string; address: string | null };

/** 「更多」→ 教室地點：一個分部一列，有地址的整列點了開地圖。 */
export function locationsFlex(opts: { classroomName: string; locations: ClassroomLocation[] }): LineMessage {
  const rows: LineMessage[] = [];
  opts.locations.forEach((loc, i) => {
    if (i > 0) rows.push({ type: "separator", color: ROW_DIVIDER });
    rows.push({
      type: "box",
      layout: "horizontal",
      spacing: "md",
      paddingTop: "md",
      paddingBottom: "md",
      ...(loc.address ? { action: { type: "uri", label: "地圖", uri: mapsUri(loc.address) } } : {}),
      contents: [
        {
          type: "box",
          layout: "vertical",
          flex: 1,
          contents: [
            { type: "text", text: loc.name, size: "sm", weight: "bold", color: TEXT_MAIN, wrap: true },
            { type: "text", text: loc.address ?? "地址請問老師", size: "xs", color: TEXT_MUTED, wrap: true },
          ],
        },
        ...(loc.address
          ? [{ type: "text", text: "地圖 ›", flex: 0, size: "sm", weight: "bold", color: BRAND_DARK, gravity: "center" }]
          : []),
      ],
    });
  });
  return {
    type: "flex",
    altText: `${opts.classroomName} 教室地點`,
    contents: {
      type: "bubble",
      size: "mega",
      header: header("教室地點", opts.classroomName),
      body: { type: "box", layout: "vertical", paddingAll: "lg", paddingTop: "sm", contents: rows },
    },
  };
}

// ── 價目表 ──────────────────────────────────────────────────────────────────

export type PriceCard = { name: string; sessions: number; price: number };
export type PriceGroup = { title: string; note?: string; cards: PriceCard[] };

function priceRow(card: PriceCard): LineMessage {
  const perSession = card.sessions > 1 ? ` · 單堂 $${formatMoney(Math.round(card.price / card.sessions))}` : "";
  return {
    type: "box",
    layout: "horizontal",
    spacing: "md",
    paddingTop: "md",
    paddingBottom: "md",
    contents: [
      {
        type: "box",
        layout: "vertical",
        flex: 1,
        contents: [
          { type: "text", text: card.name, size: "sm", weight: "bold", color: TEXT_MAIN, wrap: true },
          { type: "text", text: `${card.sessions} 堂${perSession}`, size: "xs", color: TEXT_MUTED },
        ],
      },
      {
        type: "text",
        text: card.price === 0 ? "免費" : `$${formatMoney(card.price)}`,
        flex: 0,
        size: "md",
        weight: "bold",
        color: BRAND_DARK,
        gravity: "center",
      },
    ],
  };
}

/** 價目表：一組一張卡（通用課卡／各舞種複習卡／體驗課）。 */
export function priceListFlex(opts: {
  classroomName: string;
  groups: PriceGroup[];
  /** Bound students get a 購買課卡 button (LIFF). */
  buyUri?: string | null;
}): LineMessage {
  const groups = opts.groups.filter((g) => g.cards.length > 0).slice(0, MAX_BUBBLES);
  if (groups.length === 0) return { type: "text", text: `${opts.classroomName}目前沒有公開的課卡。` };
  const bubbles = groups.map((group) => {
    const rows: LineMessage[] = [];
    group.cards.forEach((card, i) => {
      if (i > 0) rows.push({ type: "separator", color: ROW_DIVIDER });
      rows.push(priceRow(card));
    });
    if (group.note) rows.push({ type: "text", text: group.note, size: "xs", color: TEXT_MUTED, wrap: true, margin: "md" });
    const actions = footer(opts.buyUri ? [uriButton("購買課卡", opts.buyUri, true)] : []);
    return {
      type: "bubble",
      size: "kilo",
      header: header(group.title, `${opts.classroomName} · 價目表`),
      body: { type: "box", layout: "vertical", paddingAll: "lg", paddingTop: "sm", contents: rows },
      ...(actions ? { footer: actions } : {}),
    };
  });
  return {
    type: "flex",
    altText: `${opts.classroomName} 價目表`,
    contents: bubbles.length === 1 ? bubbles[0] : { type: "carousel", contents: bubbles },
  };
}

// ── 我的課卡 ────────────────────────────────────────────────────────────────

export type MyCard = {
  name: string;
  serial: string;
  remainingSessions: number;
  totalSessions: number;
  /** Set when unpaid — the amount still owed. */
  unpaidAmount: number | null;
  /** 使用期限的最後一天「2027-03-15」；不限期就不寫。 */
  validUntil?: string | null;
};

function myCardRow(card: MyCard): LineMessage {
  const unpaid = card.unpaidAmount !== null;
  const detail = [
    card.serial,
    card.validUntil && `用到 ${card.validUntil.slice(5).split("-").map(Number).join("/")}`,
    unpaid && `未付 $${formatMoney(card.unpaidAmount!)}`,
  ].filter(Boolean);
  const exhausted = card.remainingSessions <= 0;
  return {
    type: "box",
    layout: "horizontal",
    spacing: "md",
    paddingTop: "md",
    paddingBottom: "md",
    contents: [
      {
        type: "box",
        layout: "vertical",
        flex: 1,
        contents: [
          { type: "text", text: card.name, size: "sm", weight: "bold", color: TEXT_MAIN, wrap: true },
          {
            type: "text",
            text: detail.join(" · "),
            size: "xs",
            wrap: true,
            color: unpaid ? WARNING : TEXT_MUTED,
          },
        ],
      },
      {
        type: "text",
        text: exhausted ? "已用完" : `剩 ${card.remainingSessions}／${card.totalSessions} 堂`,
        flex: 0,
        size: "sm",
        weight: "bold",
        color: exhausted ? TEXT_MUTED : BRAND_DARK,
        gravity: "center",
      },
    ],
  };
}

export function myCardsFlex(opts: {
  studentName: string;
  classroomName: string;
  cards: MyCard[];
  cardsUri: string;
  buyUri: string;
  /** Bound to more than one student → offer the LIFF picker. */
  switchUri?: string | null;
}): LineMessage {
  const rows: LineMessage[] = [];
  if (opts.cards.length === 0) {
    rows.push({ type: "text", text: "目前沒有可以用的課卡。", size: "sm", color: TEXT_MAIN, wrap: true });
  }
  opts.cards.forEach((card, i) => {
    if (i > 0) rows.push({ type: "separator", color: ROW_DIVIDER });
    rows.push(myCardRow(card));
  });
  const owed = opts.cards.reduce((sum, c) => sum + (c.unpaidAmount ?? 0), 0);
  if (owed > 0) {
    rows.push({
      type: "text",
      text: `尚未付款 $${formatMoney(owed)}，上課時請找小幫手付款。`,
      size: "xs",
      color: WARNING,
      wrap: true,
      margin: "md",
    });
  }
  const buttons = [
    uriButton(opts.cards.length === 0 ? "購買課卡" : "續卡／購買", opts.buyUri, true),
    uriButton("查看全部課卡", opts.cardsUri),
    ...(opts.switchUri ? [uriButton("切換學生", opts.switchUri)] : []),
  ];
  return {
    type: "flex",
    altText: `${opts.studentName} 的課卡`,
    contents: {
      type: "bubble",
      size: "mega",
      header: header(`${opts.studentName} 的課卡`, opts.classroomName),
      body: { type: "box", layout: "vertical", paddingAll: "lg", paddingTop: "sm", contents: rows },
      footer: footer(buttons),
    },
  };
}

// ── 簽到卡（學生從簽到完成頁傳「我簽到了」回來）──────────────────────────────

/** How one check-in was paid for. */
export type CheckinPayment =
  | { kind: "card"; cardName: string; remainingSessions: number; unpaidAmount: number | null }
  | { kind: "dropIn"; amount: number; isPaid: boolean; optionName: string | null }
  | { kind: "term" }
  | { kind: "none" };

export type CheckinReceiptRow = { startTime: Date; lessonName: string; payment: CheckinPayment };

function paymentLine(p: CheckinPayment): { text: string; warn: boolean } {
  switch (p.kind) {
    case "card":
      return {
        text:
          `${p.cardName} · 剩 ${p.remainingSessions} 堂` +
          (p.unpaidAmount !== null ? ` · 未付 $${formatMoney(p.unpaidAmount)}` : ""),
        warn: p.unpaidAmount !== null,
      };
    case "dropIn":
      return {
        text: `${p.optionName ?? "單堂"} $${formatMoney(p.amount)}${p.isPaid ? "" : " · 未付"}`,
        warn: !p.isPaid,
      };
    case "term":
      return { text: "報名整期", warn: false };
    case "none":
      return { text: "還沒選課卡，請找老師確認", warn: true };
  }
}

function checkinRow(row: CheckinReceiptRow): LineMessage {
  const pay = paymentLine(row.payment);
  return {
    type: "box",
    layout: "horizontal",
    spacing: "md",
    paddingTop: "md",
    paddingBottom: "md",
    contents: [
      { type: "text", text: taipeiParts(row.startTime).hhmm, flex: 0, size: "sm", weight: "bold", color: BRAND_DARK },
      {
        type: "box",
        layout: "vertical",
        flex: 1,
        contents: [
          { type: "text", text: row.lessonName, size: "sm", weight: "bold", color: TEXT_MAIN, wrap: true },
          { type: "text", text: pay.text, size: "xs", color: pay.warn ? WARNING : TEXT_MUTED, wrap: true },
        ],
      },
    ],
  };
}

/**
 * 今天的簽到卡：一個學生一張（同一個 LINE 綁了幾個學生、今天都有簽到 → carousel）。
 * `owed` = 這張卡片上還沒付的錢（未付課卡＋未付單堂，同一張卡只算一次）。
 */
export function checkinReceiptFlex(opts: {
  dateLabel: string;
  students: { name: string; classroomName: string; rows: CheckinReceiptRow[]; owed: number }[];
  cardsUri: string;
}): LineMessage {
  const bubbles = opts.students.map((s) => {
    const rows: LineMessage[] = [];
    s.rows.forEach((row, i) => {
      if (i > 0) rows.push({ type: "separator", color: ROW_DIVIDER });
      rows.push(checkinRow(row));
    });
    if (s.owed > 0) {
      rows.push({
        type: "text",
        text: `尚未付款 $${formatMoney(s.owed)}，下課請找小幫手付款。`,
        size: "xs",
        color: WARNING,
        wrap: true,
        margin: "md",
      });
    }
    return {
      type: "bubble",
      size: "mega",
      header: header(`✅ ${s.name} 簽到完成`, `${s.classroomName} · ${opts.dateLabel}`),
      body: { type: "box", layout: "vertical", paddingAll: "lg", paddingTop: "sm", contents: rows },
      footer: footer([uriButton("查看我的課卡", opts.cardsUri)]),
    };
  });
  const names = opts.students.map((s) => s.name).join("、");
  return {
    type: "flex",
    altText: `${names} 今天簽到完成`,
    contents: bubbles.length === 1 ? bubbles[0] : { type: "carousel", contents: bubbles },
  };
}

// ── Quick replies ───────────────────────────────────────────────────────────

export type QuickChoice = { label: string; data: string; displayText?: string };

/** A text message with tappable chips under it (LINE quick reply, max 13). */
export function quickReplyText(text: string, choices: QuickChoice[]): LineMessage {
  return {
    type: "text",
    text,
    quickReply: {
      items: choices.slice(0, 13).map((c) => ({
        type: "action",
        action: {
          type: "postback",
          // Quick-reply labels are capped at 20 chars.
          label: c.label.slice(0, 20),
          data: c.data,
          displayText: c.displayText ?? c.label,
        },
      })),
    },
  };
}
