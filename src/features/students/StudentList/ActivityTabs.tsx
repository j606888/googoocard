"use client";

import InfoTip from "@/components/InfoTip";
import SegmentedTabs from "@/components/SegmentedTabs";
import { ACTIVE_DAYS, ActivityView, StudentActivity } from "./studentFilters";

/** 「全部」分頁裡三區的標題；單獨一區的說明也在這裡。 */
export const ACTIVITY_META: Record<StudentActivity, { label: string; desc: string }> = {
  active: { label: "在上課", desc: `近 ${ACTIVE_DAYS} 天有出席` },
  idle: { label: "有卡沒來", desc: `還有剩堂，但超過 ${ACTIVE_DAYS} 天沒來` },
  gone: { label: "已離開", desc: `超過 ${ACTIVE_DAYS} 天沒來，也沒有可用課卡` },
};

const VIEWS: { value: ActivityView; label: string }[] = [
  { value: "chase", label: "要追的" },
  { value: "active", label: "在上課" },
  { value: "all", label: "全部" },
];

/**
 * 名單上方的分頁：要追的／在上課／全部，人數跟在後面當小字。
 * 人數寫在 label 裡而不是 `hint`：手機上分頁字和數字不能拆行。
 */
const ActivityTabs = ({
  value,
  onChange,
  counts,
  className,
}: {
  value: ActivityView;
  onChange: (next: ActivityView) => void;
  counts: Record<ActivityView, number>;
  className?: string;
}) => (
  <SegmentedTabs
    variant="underline"
    ariaLabel="學生名單分頁"
    value={value}
    onChange={onChange}
    className={className}
    options={VIEWS.map(({ value: view, label }) => ({
      value: view,
      label: (
        <span className="whitespace-nowrap">
          {label}
          <span
            className={`ml-1.5 rounded-full px-1.5 py-px text-xs font-semibold tabular-nums ${
              view === value ? "bg-primary-100 text-primary-900" : "bg-fill text-ink"
            }`}
          >
            {counts[view]}
          </span>
        </span>
      ),
    }))}
  />
);

/** 各分頁怎麼算——說明收在 ⓘ 裡，畫面上不常駐。 */
export const ActivityInfoTip = ({ className }: { className?: string }) => (
  <InfoTip label="分頁說明：要追的、在上課、全部" className={className}>
    <dl className="flex flex-col gap-2">
      <div>
        <dt className="font-semibold text-ink">要追的</dt>
        <dd className="text-ink-2">
          沒卡了還在上課、只剩 1 堂、有卡但 {ACTIVE_DAYS} 天沒來。一個人只出現在最前面符合的那一組。
        </dd>
      </div>
      <div>
        <dt className="font-semibold text-ink">在上課</dt>
        <dd className="text-ink-2">{ACTIVITY_META.active.desc}</dd>
      </div>
      <div>
        <dt className="font-semibold text-ink">全部</dt>
        <dd className="text-ink-2">在上課、有卡沒來、已離開三區；已離開的收在最下面。</dd>
      </div>
    </dl>
  </InfoTip>
);

export default ActivityTabs;
