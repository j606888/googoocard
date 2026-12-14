import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useSizeClass } from "@/hooks/useMediaQuery";
import { useWebPush } from "@/hooks/useWebPush";
import { DevicePushOff, DevicePushOn } from "./DevicePush";
import NotificationDetail from "./NotificationDetail";
import NotificationList from "./NotificationList";
import { type NotificationSettingsState, useNotificationSettings } from "./useNotificationSettings";

/**
 * 通知設定（2026-12-15 改版）。手機：列表 → 點進去看細節；電腦：左邊列表、右邊細節。
 * App 的同一頁是 mobile/src/app/notifications.tsx，這裡改了那邊要跟著改。
 */
const NotificationSettings = () => {
  const settings = useNotificationSettings();
  const device = useWebPush();
  const expanded = useSizeClass() === "expanded";
  const { selected } = settings;

  if (!expanded && selected) {
    return (
      <div className="flex flex-col gap-4 px-5 pb-8 pt-3">
        <CompactHeader title={selected.label} backHref={settings.listHref} />
        <NotificationDetail item={selected} settings={settings} />
      </div>
    );
  }

  const list = settings.isLoading ? (
    <ListSkeleton />
  ) : settings.isError ? (
    <p className="py-8 text-sm text-ink-2">通知設定讀取失敗，請重新整理再試一次。</p>
  ) : null;

  if (!expanded) {
    return (
      <div className="flex flex-col px-5 pb-8 pt-3">
        <CompactHeader title="通知" backHref="/account" />
        <div className="mt-2 empty:hidden">
          <DevicePushOff {...device} />
        </div>
        {list ?? <NotificationList settings={settings} />}
        <div className="mt-3.5 flex flex-col items-start border-t border-line pt-1.5">
          <div className="w-full">
            <DevicePushOn {...device} />
          </div>
          <ResetButton settings={settings} />
        </div>
      </div>
    );
  }

  const shown = selected ?? settings.first;
  return (
    <div className="flex flex-col gap-2 px-8 py-7">
      <header className="flex min-h-12 items-center gap-6">
        <h1 className="flex-1 text-[26px] font-bold text-ink">通知</h1>
        <DevicePushOn {...device} />
      </header>
      <div className="flex items-start gap-12">
        <div className="flex w-full max-w-[420px] flex-col">
          <DevicePushOff {...device} />
          {list ?? <NotificationList settings={settings} activeType={shown?.type} onSelect={settings.selectInPlace} />}
          <div className="pt-3">
            <ResetButton settings={settings} />
          </div>
        </div>
        {shown && (
          <section aria-label={shown.label} className="flex min-w-0 max-w-[520px] flex-1 flex-col gap-5 pt-[18px]">
            <h2 className="text-xl font-bold text-ink">{shown.label}</h2>
            <NotificationDetail item={shown} settings={settings} />
          </section>
        )}
      </div>
    </div>
  );
};

const CompactHeader = ({ title, backHref }: { title: string; backHref: string }) => (
  <header className="-ml-3 flex items-center gap-1">
    <Link href={backHref} aria-label="返回" className="flex size-11 items-center justify-center text-ink">
      <ChevronLeft className="size-6" />
    </Link>
    <h1 className="text-[22px] font-bold text-ink">{title}</h1>
  </header>
);

const ResetButton = ({ settings }: { settings: NotificationSettingsState }) =>
  settings.isCustomized ? (
    <Button variant="ghost" onClick={settings.reset} className="-ml-3 text-primary-800">
      恢復建議設定
    </Button>
  ) : null;

const ListSkeleton = () => (
  <div className="flex flex-col gap-4 pt-6">
    {Array.from({ length: 6 }, (_, i) => (
      <Skeleton key={i} className="h-9 w-full" />
    ))}
  </div>
);

export default NotificationSettings;
