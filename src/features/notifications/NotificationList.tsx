import Link from "next/link";
import {
  AlarmClock,
  Bell,
  CalendarPlus,
  CalendarClock,
  ChevronRight,
  DollarSign,
  History,
  ListChecks,
  type LucideIcon,
  RefreshCw,
  UserPlus,
} from "lucide-react";
import { Switch } from "@/components/ui/switch";
import type { NotificationPreferenceItem, NotificationScope, NotificationType } from "@/store/slices/me";
import { cn } from "@/lib/utils";
import type { NotificationSettingsState } from "./useNotificationSettings";

export const SCOPE_LABELS: Record<NotificationScope, string> = { OFF: "關", MINE: "我的課", ALL: "全教室" };

const ICONS: Partial<Record<NotificationType, LucideIcon>> = {
  LESSON_START: AlarmClock,
  USUAL_LESSON_UNOPENED: CalendarClock,
  ATTENDANCE_DUE: ListChecks,
  LESSON_ASSIGNED: CalendarPlus,
  ATTENDANCE_OVERDUE: History,
  CHECKOUT: DollarSign,
  NEEDS_RENEWAL: RefreshCw,
  NEW_STUDENT: UserPlus,
};

/** 列表只有名稱和開關，說明都在點進去的細節裡。 */
const NotificationList = ({
  settings,
  activeType,
  onSelect,
}: {
  settings: NotificationSettingsState;
  /** 電腦版右邊正在看的那一種。 */
  activeType?: NotificationType;
  /** 有給就在原地換（電腦），沒給就走到細節（手機）。 */
  onSelect?: (item: NotificationPreferenceItem) => void;
}) => (
  <>
    {settings.groups.map((group) => (
      <section key={group.name} className="flex flex-col">
        <h2 className="pb-1.5 pt-[18px] text-[13px] font-semibold text-ink-2">{group.name}</h2>
        <ul>
          {group.items.map((item) => {
            const Icon = ICONS[item.type] ?? Bell;
            const on = item.scope !== "OFF";
            const active = item.type === activeType;
            return (
              <li
                key={item.type}
                className={cn("-mx-3 flex items-center gap-2.5 rounded-xl px-3", active && "bg-primary-100")}
              >
                <Link
                  href={settings.hrefOf(item)}
                  aria-current={active ? "true" : undefined}
                  onClick={(e) => {
                    if (!onSelect || e.metaKey || e.ctrlKey) return;
                    e.preventDefault();
                    onSelect(item);
                  }}
                  className={cn(
                    "flex min-h-[54px] min-w-0 flex-1 items-center gap-3 rounded-lg outline-none focus-visible:ring-[3px] focus-visible:ring-primary-300",
                    on ? "text-ink" : "text-ink-3"
                  )}
                >
                  <Icon className="size-5 shrink-0 text-ink-2" />
                  <span className="flex min-w-0 items-center gap-1.5 font-medium">
                    {item.label}
                    <ChevronRight className="size-4 shrink-0 text-ink-3" />
                  </span>
                  {on && item.options.length > 2 && (
                    <span className="ml-auto shrink-0 text-sm text-ink-3">{SCOPE_LABELS[item.scope]}</span>
                  )}
                </Link>
                <Switch
                  size="lg"
                  aria-label={item.label}
                  checked={on}
                  onCheckedChange={(next) => settings.toggle(item, next)}
                />
              </li>
            );
          })}
        </ul>
      </section>
    ))}
  </>
);

export default NotificationList;
