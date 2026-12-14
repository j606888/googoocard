import { Check } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import type { NotificationPreferenceItem } from "@/store/slices/me";
import { cn } from "@/lib/utils";
import PushPreview from "./PushPreview";
import { SCOPE_LABELS } from "./NotificationList";
import type { NotificationSettingsState } from "./useNotificationSettings";

const Recommended = () => (
  <span className="shrink-0 rounded-md bg-primary-100 px-2 py-0.5 text-xs font-semibold text-primary-900">建議</span>
);

/** 一種通知的細節：長什麼樣、要不要響、什麼時候響、誰會收到、點開到哪。標題由外殼放。 */
const NotificationDetail = ({
  item,
  settings,
}: {
  item: NotificationPreferenceItem;
  settings: NotificationSettingsState;
}) => (
  <div className="flex flex-col gap-[18px]">
    <div className="rounded-[22px] bg-[#DDEBE4] px-3.5 py-6 lg:px-7 lg:py-9">
      <PushPreview {...item.example} />
    </div>

    {item.options.length > 2 ? (
      <div role="radiogroup" aria-label={item.label} className="divide-y divide-line border-b border-line">
        {item.options.map((scope) => {
          const checked = item.scope === scope;
          const hint = item.optionHints[scope];
          return (
            <button
              key={scope}
              type="button"
              role="radio"
              aria-checked={checked}
              onClick={() => settings.setScope(item, scope)}
              className="flex min-h-[54px] w-full cursor-pointer items-center gap-2.5 py-1.5 text-left outline-none hover:bg-primary-50 focus-visible:ring-[3px] focus-visible:ring-primary-300"
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium text-ink">{SCOPE_LABELS[scope]}</span>
                {hint && <span className="text-[13px] text-ink-3">{hint}</span>}
              </span>
              {item.recommended === scope && <Recommended />}
              <Check
                aria-hidden="true"
                strokeWidth={2.5}
                className={cn("size-5 shrink-0 text-primary-800", !checked && "invisible")}
              />
            </button>
          );
        })}
      </div>
    ) : (
      <label className="flex min-h-[54px] cursor-pointer items-center gap-2.5 border-b border-line">
        <span className="flex-1 font-medium text-ink">開啟</span>
        {item.recommended !== "OFF" && <Recommended />}
        <Switch
          size="lg"
          aria-label={item.label}
          checked={item.scope !== "OFF"}
          onCheckedChange={(on) => settings.toggle(item, on)}
        />
      </label>
    )}

    <dl className="flex flex-col divide-y divide-line">
      {[
        ["什麼時候", item.when],
        ["誰會收到", item.who],
        ["點開後", item.opens],
        ["關掉也看得到", item.fallback],
      ].map(([term, value]) => (
        <div key={term} className="flex gap-4 py-3 leading-relaxed">
          <dt className="w-[92px] shrink-0 text-sm leading-6 text-ink-3">{term}</dt>
          <dd className="flex-1 text-[15px] text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  </div>
);

export default NotificationDetail;
