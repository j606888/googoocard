import { CalendarOff, Megaphone, Music, PartyPopper, Sparkles, Ticket, type LucideIcon } from "lucide-react";
import { SCHEDULE_EVENT_LABELS, type ScheduleEventKind } from "@/lib/scheduleEvents";
import { cn } from "@/lib/utils";

type KindMeta = {
  label: string;
  Icon: LucideIcon;
  /** Pale tile behind the icon. */
  tile: string;
  /** Icon / emphasised text colour. */
  ink: string;
};

/**
 * 課表事件每一種的圖示與顏色。故意避開舞種色盤用的實心圓點——月曆上「點＝課程、
 * 小圖示＝事件」一眼分得開；停課用 danger 色，是學生最不能看漏的。
 */
export const EVENT_KIND_META: Record<ScheduleEventKind, KindMeta> = {
  trial: { label: SCHEDULE_EVENT_LABELS.trial, Icon: Sparkles, tile: "bg-accent-100", ink: "text-accent-900" },
  practice: { label: SCHEDULE_EVENT_LABELS.practice, Icon: Music, tile: "bg-primary-100", ink: "text-primary-900" },
  party: { label: SCHEDULE_EVENT_LABELS.party, Icon: PartyPopper, tile: "bg-warning-100", ink: "text-warning-900" },
  closed: { label: SCHEDULE_EVENT_LABELS.closed, Icon: CalendarOff, tile: "bg-danger-50", ink: "text-danger-700" },
  event: { label: SCHEDULE_EVENT_LABELS.event, Icon: Ticket, tile: "bg-success-100", ink: "text-success-900" },
  notice: { label: SCHEDULE_EVENT_LABELS.notice, Icon: Megaphone, tile: "bg-neutral-100", ink: "text-neutral-800" },
};

/** The kind's icon on its pale tile — leads every event row. */
export function EventKindTile({ kind, className }: { kind: ScheduleEventKind; className?: string }) {
  const { Icon, tile, ink } = EVENT_KIND_META[kind];
  return (
    <span aria-hidden className={cn("grid size-9 shrink-0 place-items-center rounded-xl", tile, ink, className)}>
      <Icon className="size-[18px]" />
    </span>
  );
}

/** Tiny glyph for a month-grid cell (next to the lesson dots). */
export function EventKindGlyph({ kind, className }: { kind: ScheduleEventKind; className?: string }) {
  const { Icon, ink } = EVENT_KIND_META[kind];
  return <Icon aria-hidden className={cn("size-3 shrink-0", ink, className)} strokeWidth={2.5} />;
}

/** At most this many glyphs per cell, one per kind, 停課 first. */
export function cellKinds(kinds: ScheduleEventKind[], max = 2): ScheduleEventKind[] {
  const unique = [...new Set(kinds)];
  unique.sort((a, b) => (a === "closed" ? -1 : b === "closed" ? 1 : 0));
  return unique.slice(0, max);
}
