import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  type NotificationPreferenceItem,
  type NotificationScope,
  useGetNotificationPreferencesQuery,
  useResetNotificationPreferencesMutation,
  useUpdateNotificationPreferenceMutation,
} from "@/store/slices/me";

/** 設定頁標「建議」的原則見 src/lib/notificationTypes.ts；文字、範例都是 API 給的。 */
export const useNotificationSettings = () => {
  const { data, isLoading, isError } = useGetNotificationPreferencesQuery();
  const [update] = useUpdateNotificationPreferenceMutation();
  const [resetAll] = useResetNotificationPreferencesMutation();
  const router = useRouter();
  const pathname = usePathname();
  // 選到哪一種記在網址（?type=）：手機的返回鍵回到列表，電腦重新整理停在同一種。
  const selectedType = useSearchParams().get("type");

  const items = data?.items ?? [];
  const groups: { name: string; items: NotificationPreferenceItem[] }[] = [];
  for (const item of items) {
    const group = groups.find((g) => g.name === item.group);
    if (group) group.items.push(item);
    else groups.push({ name: item.group, items: [item] });
  }

  const saveFailed = () => toast.error("儲存失敗，請稍後再試");
  const setScope = (item: NotificationPreferenceItem, scope: NotificationScope) => {
    if (scope === item.scope) return;
    update({ type: item.type, scope }).unwrap().catch(saveFailed);
  };

  return {
    isLoading,
    isError,
    groups,
    /** 網址指定的那一種；沒指定或不認得是 null。 */
    selected: items.find((item) => item.type === selectedType) ?? null,
    first: items[0] ?? null,
    hrefOf: (item: NotificationPreferenceItem) => `${pathname}?type=${item.type}`,
    listHref: pathname,
    /** 電腦版左右並排，換一種不留瀏覽紀錄。 */
    selectInPlace: (item: NotificationPreferenceItem) =>
      router.replace(`${pathname}?type=${item.type}`, { scroll: false }),
    setScope,
    toggle: (item: NotificationPreferenceItem, on: boolean) =>
      setScope(item, on ? item.switchOn : "OFF"),
    isCustomized: items.some((item) => item.scope !== item.recommended),
    reset: () => resetAll().unwrap().catch(saveFailed),
  };
};

export type NotificationSettingsState = ReturnType<typeof useNotificationSettings>;
